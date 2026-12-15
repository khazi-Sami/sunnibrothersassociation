/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const source = fs.readFileSync('lib/prisma.ts', 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const moduleShim = { exports: {} };
const sandbox = { module: moduleShim, exports: moduleShim.exports, URL, process: { env: { VERCEL_ENV: 'preview', DATABASE_URL: 'postgres://do-not-connect' } }, require: () => { throw new Error('Database dependency was loaded'); } };
// Allow imports to load as inert stubs; no connection may be constructed.
sandbox.require = () => ({ PrismaClient: class { constructor() { throw new Error('connected'); } }, PrismaPg: class {}, Pool: class { constructor() { throw new Error('connected'); } } });
vm.runInNewContext(compiled, sandbox);
assert.throws(() => moduleShim.exports.getPrisma(), /disabled in preview/);
sandbox.process.env.VERCEL_GIT_COMMIT_REF = 'feat/student-registration-approval';
assert.throws(() => moduleShim.exports.getPrisma(), /disabled in preview/);
sandbox.process.env.DATABASE_URL = 'postgresql://test:secret@ep-restless-mouse-biyjl3zv.c-5.ap-southeast-1.aws.neon.tech/neondb';
assert.throws(() => moduleShim.exports.getPrisma(), /connected/);
sandbox.process.env.VERCEL_GIT_COMMIT_REF = 'other-branch';
assert.throws(() => moduleShim.exports.getPrisma(), /disabled in preview/);
console.log('Preview database restricted to verified branch and endpoint: PASS');
const productionModule = { exports: {} };
let constructed = 0;
const productionSandbox = { module: productionModule, exports: productionModule.exports, URL, process: { env: { VERCEL_ENV: 'production', DATABASE_URL: 'postgresql://example.test/demo' } }, require: () => ({ PrismaClient: class { constructor() { constructed++; } }, PrismaPg: class {}, Pool: class {} }) };
vm.runInNewContext(compiled, productionSandbox);
assert.equal(productionModule.exports.getPrisma(), productionModule.exports.getPrisma());
assert.equal(constructed, 1);
console.log('Production Prisma client reused per runtime: PASS');
