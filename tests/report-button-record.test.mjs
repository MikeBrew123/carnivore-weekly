/**
 * "Email me" and "Save as PDF" presses are kept on the report row for internal
 * reporting. No email is sent and no database is touched: fetch is stubbed.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const worker = (await import('file://' + path.join(REPO, 'api', 'calculator-api.js'))).default;
const ENV = { SUPABASE_URL: 'https://stub.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k', RESEND_API_KEY: 'k' };
const SESSION = '11111111-2222-3333-4444-555555555555';

async function call(route, body, { reportJson = { model: 'm' }, sendOk = true, patchThrows = false, found = true } = {}) {
  const real = globalThis.fetch;
  const patches = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    const reply = (ok, data) => ({ ok, status: ok ? 200 : 500, json: async () => data, text: async () => '' });
    if (opts.method === 'PATCH') {
      if (patchThrows) throw new Error('db down');
      patches.push({ url: u, body: JSON.parse(opts.body) });
      return reply(true, {});
    }
    if (u.includes('api.resend.com')) return reply(sendOk, { id: 'x' });
    if (u.includes('calculator_reports')) {
      return reply(true, found ? [{ email: 'buyer@example.com', report_html: 'x'.repeat(200), report_json: reportJson }] : []);
    }
    if (u.includes('cw_assessment_sessions')) return reply(true, [{ payment_status: 'completed' }]);
    return reply(true, []);
  };
  try {
    const res = await worker.fetch(new Request(`https://w.dev/api/v1/calculator/${route}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    }), ENV, { waitUntil() {} });
    return { status: res.status, patches };
  } finally {
    globalThis.fetch = real;
  }
}

const email = { session_id: SESSION, email: 'buyer@example.com' };
let r = await call('email-report', email);
assert.equal(r.status, 200);
assert.equal(r.patches.length, 1);
assert.ok(r.patches[0].body.report_json.email_pressed_at);
assert.equal(r.patches[0].body.report_json.model, 'm', 'existing report_json is kept');

r = await call('email-report', email, { sendOk: false });
assert.equal(r.patches.length, 0, 'a failed send is not recorded');

r = await call('email-report', email, { patchThrows: true });
assert.equal(r.status, 200, 'a recording failure never fails the send');

r = await call('report-pdf-click', { session_id: SESSION });
assert.equal(r.status, 200);
assert.ok(r.patches[0].body.report_json.pdf_pressed_at);

r = await call('report-pdf-click', { session_id: SESSION }, { reportJson: { pdf_pressed_at: 'earlier' } });
assert.equal(r.patches.length, 0, 'first press wins');

for (const [body, opts] of [[{ session_id: SESSION }, { found: false }], [{ session_id: 'x&select=*' }, {}], [{}, {}], [{ session_id: SESSION }, { patchThrows: true }]]) {
  r = await call('report-pdf-click', body, opts);
  assert.equal(r.status, 200);
  assert.equal(r.patches.length, 0);
}
console.log('report-button-record: all checks passed');
