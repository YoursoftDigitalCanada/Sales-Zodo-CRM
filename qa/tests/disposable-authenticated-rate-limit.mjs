import assert from 'node:assert/strict';

const apiUrl = process.env.QA_API_URL;
const runId = process.env.QA_RUN_ID;
const password = process.env.QA_SEED_PASSWORD;
const databaseUrl = process.env.DATABASE_URL;
if (!apiUrl || !/^http:\/\/127\.0\.0\.1:\d+$/.test(apiUrl)) {
  throw new Error('QA_API_URL must be an explicit loopback URL');
}
const database = new URL(databaseUrl || '');
if (
  !['127.0.0.1', 'localhost'].includes(database.hostname)
  || !['/qa_codex_', '/sales_crm_qa_'].some((prefix) => database.pathname.startsWith(prefix))
) {
  throw new Error('DATABASE_URL must target a disposable local QA database');
}
if (!runId || !password) throw new Error('Disposable QA identity is required');

async function tokenFor(tenant) {
  const response = await fetch(`${apiUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: `qa-${runId}-admin-${tenant}@example.invalid`,
      password,
    }),
  });
  const result = await response.json();
  assert.equal(response.status, 200, `${tenant} login failed: ${result.message}`);
  assert.ok(result.data?.token);
  return result.data.token;
}

for (const tenant of ['alpha', 'beta']) {
  const token = await tokenFor(tenant);
  for (let batch = 0; batch < 11; batch += 1) {
    const responses = await Promise.all(Array.from({ length: 10 }, () => fetch(
      `${apiUrl}/api/v1/leads?limit=1`,
      { headers: { Authorization: `Bearer ${token}` } },
    )));
    for (const response of responses) {
      assert.equal(response.status, 200, `${tenant} request was blocked with ${response.status}`);
    }
  }
  console.log(`PASS ${tenant}: 110 protected requests from the same client IP`);
}
