const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const t0 = Date.UTC(2026, 11, 10, 15, 19, 28, 627);
const day = 86400000;

async function fixture(t) {
  const { startReceipt, orderReceipt, pruneReceipts } = await import('../notifications/order-receipts.mjs');
  const sql = new DatabaseSync(':memory:');
  sql.exec(require('node:fs').readFileSync(require.resolve('../notifications/schema.sql'),'utf8'));
  t.after(() => sql.close());
  t.mock.timers.enable({ apis: ['Date'], now: t0 });
  function statement(query, values = []) {
    return {
      bind: (...params) => statement(query, params),
      run: () => ({ meta: sql.prepare(query).run(...values) }),
    };
  }
  const db = { prepare: query => statement(query) };
  const start = (uid = 'member-a', event = 'count-fictional/revision-one') =>
    startReceipt(db, { event, uid, endpoint: 'https://push.example.invalid/fictional' });
  const row = ticket => sql.prepare('SELECT * FROM order_receipts WHERE id=?').get(ticket.id);
  const report = (ticket, stage, listed) =>
    orderReceipt({ json: async () => ({ ...ticket, stage, listed }) }, db, status => status);
  return { start, row, report, prune:()=>pruneReceipts(db), advance: ms => t.mock.timers.tick(ms) };
}

test('an attempt without a handset receipt leaves receive, display and click unknown', async t => {
  const f = await fixture(t), ticket = await f.start();
  const r = f.row(ticket);
  assert.equal(r.started, t0);
  assert.equal(r.upstream, null); // Creating an attempt alone does not record provider acceptance.
  for (const field of ['received', 'display', 'listed', 'seen', 'duplicate']) assert.equal(r[field], null);
});

test('two recipients of one revision can report seconds and minutes apart', async t => {
  const f = await fixture(t), a = await f.start(), b = await f.start('member-b');
  f.advance(3169);
  await f.report(a, 'displayed', 'yes');
  assert.equal(f.row(b).received, null);
  f.advance(199870 - 3169);
  await f.report(b, 'received');
  assert.equal(f.row(b).received - t0, 199870);
  assert.equal(f.row(a).received - t0, 3169);
  assert.equal(f.row(a).seen, null);
});

test('a later receive callback cannot replace an earlier display receipt time', async t => {
  const f = await fixture(t), a = await f.start();
  f.advance(12);
  await f.report(a, 'displayed', 'no');
  f.advance(30);
  await f.report(a, 'received');
  assert.equal(f.row(a).received, t0 + 12);
  assert.equal(f.row(a).display, 'ok');
  assert.equal(f.row(a).listed, 'no');
});

test('click arriving first is recorded once and leaves display evidence unknown', async t => {
  const f = await fixture(t), a = await f.start();
  f.advance(20);
  await f.report(a, 'seen');
  assert.equal(f.row(a).display, null);
  f.advance(40);
  await f.report(a, 'displayed', 'unknown');
  await f.report(a, 'seen');
  assert.equal(f.row(a).received, t0 + 20);
  assert.equal(f.row(a).seen, t0 + 20);
  assert.equal(f.row(a).listed, 'unknown');
});

test('retry of one revision has its own receipt and cannot borrow an earlier attempt credential', async t => {
  const f = await fixture(t), first = await f.start(), retry = await f.start();
  assert.notEqual(first.id, retry.id);
  assert.equal(await f.report({ id: retry.id, token: first.token }, 'displayed', 'yes'), 404);
  await f.report(retry, 'duplicate');
  assert.equal(f.row(retry).duplicate, t0);
  assert.equal(f.row(retry).display, null);
  assert.equal(f.row(first).received, null);
});

test('a failed display can recover without overwriting the earliest receive time or inferring a click', async t => {
  const f = await fixture(t), a = await f.start();
  await f.report(a, 'display-error');
  assert.equal(f.row(a).display, 'display-error');
  f.advance(100);
  await f.report(a, 'displayed', 'yes');
  await f.report(a, 'display-error');
  assert.equal(f.row(a).received, t0);
  assert.equal(f.row(a).display, 'ok');
  assert.equal(f.row(a).seen, null);
});

test('unknown list result values cannot turn a device with no evidence into a confirmed receipt', async t => {
  const f = await fixture(t), a = await f.start();
  for (const value of [undefined, 'visible', true]) {
    assert.equal(await f.report(a, 'displayed', value), 400);
  }
  assert.equal(f.row(a).received, null);
});

test('the two-day receipt cutoff and seven-day scheduled removal are different boundaries', async t => {
  const f = await fixture(t), a = await f.start();
  f.advance(2 * day - 1);
  assert.equal(await f.report(a, 'received'), 204);
  f.advance(1);
  assert.equal(await f.report(a, 'seen'), 404);
  assert.equal(f.row(a).seen, null);
  f.advance(5 * day);
  const newer = await f.start('member-b');
  assert.ok(f.row(a));
  f.advance(1);
  await f.start();
  assert.ok(f.row(a));
  await f.prune();
  assert.equal(f.row(a), undefined);
  assert.ok(f.row(newer));
});
