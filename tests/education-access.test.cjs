/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");
function load(path) {
  const mod = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  vm.runInNewContext(js, { module: mod, exports: mod.exports, Response });
  return mod.exports;
}
const { mayRevealMeetUrl } = load("lib/education/access.ts");
for (const status of ["SCHEDULED", "ENDED", "CANCELLED"]) assert.equal(mayRevealMeetUrl(false, true, status), false);
assert.equal(mayRevealMeetUrl(false, true, "LIVE"), true);
assert.equal(mayRevealMeetUrl(false, false, "LIVE"), false);
assert.equal(mayRevealMeetUrl(true, false, "SCHEDULED"), true);
const legacy = load("proxy.ts");
assert.equal(legacy.proxy().status, 404);
assert.equal(legacy.proxy().headers.get("cache-control"), "no-store");
console.log("education access policy tests passed");
