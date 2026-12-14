/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const source = fs.readFileSync('lib/prisma.ts', 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const moduleShim = { exports: {} };
const sandbox = { module: moduleShim, exports: moduleShim.exports, process: { env: { VERCEL_ENV: 'preview', DATABASE_URL: 'postgres://do-not-connect' } }, require: () => { throw new Error('Database dependency was loaded'); } };
// Allow imports to load as inert stubs; no connection may be constructed.
sandbox.require = () => ({ PrismaClient: class { constructor() { throw new Error('connected'); } }, PrismaPg: class {}, Pool: class { constructor() { throw new Error('connected'); } } });
vm.runInNewContext(compiled, sandbox);
assert.throws(() => moduleShim.exports.getPrisma(), /disabled in preview/);
console.log('Preview database connection blocked: PASS');
