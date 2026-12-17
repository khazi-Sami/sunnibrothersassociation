import assert from "node:assert/strict";
import test from "node:test";
import { unzipSync, zipSync, strToU8 } from "fflate";
import { sheetsBlob } from "../lib/centre/export.ts";
import { IMPORT_CATALOG, IMPORT_TYPES } from "../lib/admin/importCatalog.ts";
import { MAX_IMPORT_ROWS, parseXlsx, WorkbookError } from "../lib/admin/xlsx.ts";

async function workbook(headers, rows = []) {
  const blob = await sheetsBlob([{ name: "Import", rows: [headers, ...rows] }]);
  return new Uint8Array(await blob.arrayBuffer());
}

test("all supported import templates round trip through the bounded XLSX reader", async () => {
  for (const type of IMPORT_TYPES) {
    const template = await workbook(IMPORT_CATALOG[type].headers);
    assert.deepEqual(parseXlsx(template), [], `${type} template should contain no data rows`);
    assert.ok(template.byteLength < 100_000);
  }
});

test("rejects corrupt workbooks, duplicate headers, formula cells, and row overflow", async () => {
  assert.throws(() => parseXlsx(new Uint8Array([1, 2, 3])), WorkbookError);
  const duplicateHeaders = await workbook(["Email", "email"]);
  assert.throws(() => parseXlsx(duplicateHeaders), /duplicate column names/i);
  const valid = await workbook(["Name"], [["Fictional"]]);
  const packageFiles = unzipSync(valid);
  const xml = new TextDecoder().decode(packageFiles["xl/worksheets/sheet1.xml"]);
  packageFiles["xl/worksheets/sheet1.xml"] = strToU8(xml.replace(/<c r="A2"[^>]*>[\s\S]*?<\/c>/, '<c r="A2"><f>1+1</f><v>2</v></c>'));
  assert.throws(() => parseXlsx(zipSync(packageFiles)), /formula/i);
  const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, index) => [`Student ${index + 1}`]);
  const oversized = await workbook(["Name"], rows);
  assert.throws(() => parseXlsx(oversized), /at most 500 data rows/i);
});

test("retains row numbers and maps values by template headers", async () => {
  const bytes = await workbook(["Student Number", "Full Name"], [["SBA-001", "Fictional Student"]]);
  assert.deepEqual(parseXlsx(bytes), [{ rowNumber: 2, values: { "Student Number": "SBA-001", "Full Name": "Fictional Student" } }]);
});
