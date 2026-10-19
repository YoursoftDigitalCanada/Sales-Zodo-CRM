import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { verifySystemSmtp } = require('./verify-system-smtp.cjs');
const valid = { host: 'smtp.example.test', port: 465, user: 'no-reply@zodo.ca', pass: 'test-only' };
let calls = 0;
const verify = async (config) => {
  calls++;
  assert.deepEqual(config, valid);
  return { ok: true };
};

await verifySystemSmtp(valid, verify);
assert.equal(calls, 1);
await assert.rejects(verifySystemSmtp({ ...valid, user: 'personal@example.test' }, verify), /SMTP_USER/);
await assert.rejects(verifySystemSmtp({ ...valid, pass: '' }, verify), /host and password/);
await assert.rejects(verifySystemSmtp(valid, async () => ({ ok: false, error: '535 rejected' })), /535 rejected/);
assert.equal(calls, 1);
console.log('PASS system SMTP identity and authentication gate');
