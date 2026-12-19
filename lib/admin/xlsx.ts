import { unzipSync } from "fflate";

// Stay under Vercel's request-body limit with multipart overhead included.
export const MAX_IMPORT_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_IMPORT_UNCOMPRESSED_BYTES = 20 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_COLUMNS = 64;
export const MAX_IMPORT_CELL_CHARS = 4000;

export class WorkbookError extends Error {}

type ZipEntry = { name: string; compressed: number; uncompressed: number; method: number; flags: number };
export type WorkbookRow = { rowNumber: number; values: Record<string, string> };

function zipDirectory(bytes: Uint8Array): ZipEntry[] {
  if (bytes.byteLength < 22 || bytes.byteLength > MAX_IMPORT_FILE_BYTES) throw new WorkbookError("The workbook is empty or exceeds the 5 MB file limit.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  const lower = Math.max(0, bytes.length - 65_557);
  for (let index = bytes.length - 22; index >= lower; index--) {
    if (view.getUint32(index, true) === 0x06054b50) { end = index; break; }
  }
  if (end < 0) throw new WorkbookError("The uploaded file is not a valid .xlsx workbook.");
  const disk = view.getUint16(end + 4, true), centralDisk = view.getUint16(end + 6, true);
  const diskEntries = view.getUint16(end + 8, true), entries = view.getUint16(end + 10, true);
  const centralSize = view.getUint32(end + 12, true), centralOffset = view.getUint32(end + 16, true);
  const commentLength = view.getUint16(end + 20, true);
  if (disk || centralDisk || diskEntries !== entries || entries < 1 || entries > 100 || end + 22 + commentLength !== bytes.length || centralOffset + centralSize > end) {
    throw new WorkbookError("The workbook package structure is invalid or contains too many files.");
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const result: ZipEntry[] = [];
  let cursor = centralOffset;
  let total = 0;
  for (let index = 0; index < entries; index++) {
    if (cursor + 46 > bytes.length || view.getUint32(cursor, true) !== 0x02014b50) throw new WorkbookError("The workbook directory is invalid.");
    const flags = view.getUint16(cursor + 8, true), method = view.getUint16(cursor + 10, true);
    const compressed = view.getUint32(cursor + 20, true), uncompressed = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true), extraLength = view.getUint16(cursor + 30, true), entryComment = view.getUint16(cursor + 32, true);
    const next = cursor + 46 + nameLength + extraLength + entryComment;
    if (next > bytes.length || (flags & 1) !== 0 || (method !== 0 && method !== 8) || uncompressed > MAX_IMPORT_UNCOMPRESSED_BYTES) {
      throw new WorkbookError("Encrypted, unsupported, or oversized workbook content is not allowed.");
    }
    let name: string;
    try { name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength)); }
    catch { throw new WorkbookError("The workbook contains an invalid file name."); }
    if (!name || name.startsWith("/") || name.includes("\\") || name.split("/").includes("..")) throw new WorkbookError("The workbook contains an unsafe file path.");
    if (compressed === 0 ? uncompressed > 0 : uncompressed / compressed > 100) throw new WorkbookError("The workbook has an unsafe compression ratio.");
    total += uncompressed;
    if (total > MAX_IMPORT_UNCOMPRESSED_BYTES) throw new WorkbookError("The workbook expands beyond the 20 MB safety limit.");
    result.push({ name, compressed, uncompressed, method, flags });
    cursor = next;
  }
  if (cursor !== centralOffset + centralSize) throw new WorkbookError("The workbook directory has an invalid length.");
  return result;
}

function xmlText(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_match, entity: string) => {
    const token = entity.toLowerCase();
    if (token === "amp") return "&";
    if (token === "lt") return "<";
    if (token === "gt") return ">";
    if (token === "quot") return '"';
    if (token === "apos") return "'";
    const codepoint = token.startsWith("#x") ? Number.parseInt(token.slice(2), 16) : Number.parseInt(token.slice(1), 10);
    if (!Number.isFinite(codepoint) || codepoint < 0 || codepoint > 0x10ffff || (codepoint >= 0xd800 && codepoint <= 0xdfff)) return "";
    return String.fromCodePoint(codepoint);
  });
}

function attributes(xml: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const match of xml.matchAll(/([\w:.-]+)\s*=\s*(["'])(.*?)\2/g)) result[match[1]] = xmlText(match[3]);
  return result;
}

function columnIndex(reference: string): number {
  const letters = reference.match(/^[A-Z]+/i)?.[0];
  if (!letters) return -1;
  let value = 0;
  for (const letter of letters.toUpperCase()) value = value * 26 + letter.charCodeAt(0) - 64;
  return value - 1;
}

export function parseXlsx(bytes: Uint8Array): WorkbookRow[] {
  const entries = zipDirectory(bytes);
  const listed = new Set(entries.map(entry => entry.name));
  if (!listed.has("xl/workbook.xml") || !listed.has("xl/_rels/workbook.xml.rels")) throw new WorkbookError("The file is missing required Excel workbook metadata.");
  const files = unzipSync(bytes);
  const read = (name: string) => {
    const data = files[name];
    if (!data) throw new WorkbookError("The workbook is missing a required sheet.");
    if (data.byteLength > MAX_IMPORT_UNCOMPRESSED_BYTES) throw new WorkbookError("Workbook XML exceeds the size limit.");
    const value = new TextDecoder("utf-8", { fatal: true }).decode(data);
    if (/<!DOCTYPE|<!ENTITY/i.test(value)) throw new WorkbookError("External XML declarations are not allowed.");
    return value;
  };
  const workbook = read("xl/workbook.xml");
  const relations = read("xl/_rels/workbook.xml.rels");
  const sheet = workbook.match(/<sheet\b([^>]*)\/?\s*>/i);
  if (!sheet) throw new WorkbookError("The workbook does not contain a worksheet.");
  const sheetRelationId = attributes(sheet[1])["r:id"];
  if (!sheetRelationId) throw new WorkbookError("The first worksheet reference is invalid.");
  let target = "";
  for (const match of relations.matchAll(/<Relationship\b([^>]*)\/?\s*>/gi)) {
    const attrs = attributes(match[1]);
    if (attrs.Id === sheetRelationId) { target = attrs.Target || ""; break; }
  }
  if (!target || target.startsWith("/") || target.includes("..") || target.includes("\\")) throw new WorkbookError("The first worksheet path is invalid.");
  const worksheetPath = target.startsWith("xl/") ? target : `xl/${target}`;
  const worksheet = read(worksheetPath);
  const shared: string[] = [];
  if (listed.has("xl/sharedStrings.xml")) {
    const sharedXml = read("xl/sharedStrings.xml");
    for (const item of sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi)) {
      const pieces = [...item[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map(part => xmlText(part[1].replace(/<[^>]+>/g, "")));
      shared.push(pieces.join(""));
      if (shared.length > MAX_IMPORT_ROWS * MAX_IMPORT_COLUMNS) throw new WorkbookError("The workbook has too many shared text values.");
    }
  }
  const rows: Array<{ rowNumber: number; values: string[] }> = [];
  for (const rowMatch of worksheet.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/gi)) {
    const rowAttrs = attributes(rowMatch[1]);
    const rowNumber = Number(rowAttrs.r);
    if (!Number.isInteger(rowNumber) || rowNumber < 1) throw new WorkbookError("The worksheet contains an invalid row number.");
    if (rows.length > MAX_IMPORT_ROWS) throw new WorkbookError(`The workbook may contain at most ${MAX_IMPORT_ROWS} data rows.`);
    const values: string[] = [];
    for (const cell of rowMatch[2].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/gi)) {
      const attrs = attributes(cell[1]);
      const index = columnIndex(attrs.r || "");
      if (index < 0 || index >= MAX_IMPORT_COLUMNS) throw new WorkbookError(`Row ${rowNumber} contains an invalid column.`);
      if (/<f\b/i.test(cell[2])) throw new WorkbookError(`Row ${rowNumber} contains a formula. Replace formulas with values before importing.`);
      const body = cell[2];
      let value = "";
      if (attrs.t === "inlineStr") value = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map(part => xmlText(part[1].replace(/<[^>]+>/g, ""))).join("");
      else {
        const raw = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i)?.[1];
        if (raw) {
          const decoded = xmlText(raw.replace(/<[^>]+>/g, ""));
          if (attrs.t === "s") {
            const sharedIndex = Number(decoded);
            if (!Number.isInteger(sharedIndex) || sharedIndex < 0 || sharedIndex >= shared.length) throw new WorkbookError(`Row ${rowNumber} references an invalid shared string.`);
            value = shared[sharedIndex];
          } else if (attrs.t === "b") value = decoded === "1" ? "TRUE" : "FALSE";
          else value = decoded;
        }
      }
      if (value.length > MAX_IMPORT_CELL_CHARS) throw new WorkbookError(`Row ${rowNumber} contains a cell longer than ${MAX_IMPORT_CELL_CHARS} characters.`);
      values[index] = value;
    }
    rows.push({ rowNumber, values });
  }
  const nonempty = rows.filter(row => row.values.some(value => (value || "").trim()));
  if (nonempty.length < 1) throw new WorkbookError("The first worksheet is empty.");
  const headerRow = nonempty[0];
  const headers = headerRow.values.map(value => (value || "").trim());
  if (headers.some(header => !header)) throw new WorkbookError("Every column in the header row must have a name.");
  const normalizedHeaders = headers.map(header => header.toLocaleLowerCase("en-US"));
  if (new Set(normalizedHeaders).size !== normalizedHeaders.length) throw new WorkbookError("The header row contains duplicate column names.");
  const dataRows = nonempty.slice(1);
  if (dataRows.length > MAX_IMPORT_ROWS) throw new WorkbookError(`The workbook may contain at most ${MAX_IMPORT_ROWS} data rows.`);
  return dataRows.map(row => ({
    rowNumber: row.rowNumber,
    values: Object.fromEntries(headers.map((header, index) => [header, (row.values[index] || "").trim()])),
  }));
}
