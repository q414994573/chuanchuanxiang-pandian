const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { randomUUID } = require('node:crypto');
const worker = fs.readFileSync(require.resolve('../ordering/phone-service.js'), 'utf8');

function pushMessage(revision = 'revision-a') {
  return {
    title: 'Fictional order', body: 'Two items', tag: 'count-demo/' + revision,
    orderReceipt: { id: randomUUID(), token: randomUUID() },
  };
}

function handset({ storage = new Map(), network, display, list, openCache, writeCache, readCache } = {}) {
  const stages = [], notices = [], listeners = {};
  const scope = 'https://shop.example.invalid/ordering/';
  const registration = {
    scope,
    async showNotification(title, opts) {
      if (display) await display(opts.tag);
      notices.push({ title, ...opts });
    },
    getNotifications: list || (async ({ tag }) => notices.filter(n => n.tag === tag)),
  };
  const cache = {
    match: readCache || (async key => storage.get(key)?.clone()),
    put: writeCache || (async (key, value) => storage.set(key, value.clone())),
  };
  const self = { registration, addEventListener: (name, fn) => { listeners[name] = fn; } };
  async function fetch(url, options) {
    const entry = { url, ...JSON.parse(options.body) };
    stages.push(entry);
    return new Response(null, { status: network ? await network(entry) : 204 });
  }
  vm.runInNewContext(worker, {
    self, URL, AbortSignal, Response, fetch, caches: { open: openCache || (async () => cache) },
    clients: { matchAll: async () => [], openWindow: async () => {} },
  });
  function fire(type, event) {
    let work;
    listeners[type]({ ...event, waitUntil: promise => { work = promise; } });
    return work;
  }
  return {
    notices, stages,
    push: message => fire('push', { data: { json: () => message } }),
    click: n => fire('notificationclick', { notification: { ...n, close() {} } }),
  };
}

test('concurrent attempts for one revision display once and acknowledge the second as a duplicate', async () => {
  const h = handset(), first = pushMessage(), second = pushMessage();
  await Promise.all([h.push(first), h.push(second)]);
  assert.equal(h.notices.length, 1);
  assert.deepEqual(h.stages.filter(s => s.stage === 'displayed').map(s => s.id), [first.orderReceipt.id]);
  assert.deepEqual(h.stages.filter(s => s.stage === 'duplicate').map(s => s.id), [second.orderReceipt.id]);
});

test('a new service worker instance suppresses a saved revision and still displays its amendment', async () => {
  const storage = new Map(), old = handset({ storage }), replacement = handset({ storage });
  await old.push(pushMessage());
  await replacement.push(pushMessage());
  await replacement.push(pushMessage('revision-b'));
  assert.deepEqual(replacement.notices.map(n => n.tag), ['count-demo/revision-b']);
  assert.ok(replacement.stages.some(s => s.stage === 'duplicate'));
});

test('an unresolved received callback allows the browser display call to finish first', async () => {
  const hold = Promise.withResolvers(), visible = Promise.withResolvers();
  const h = handset({ network: s => s.stage === 'received' ? hold.promise : 204,
    display: () => visible.resolve() });
  const pending = h.push(pushMessage());
  await visible.promise;
  hold.resolve(204);
  await pending;
  assert.equal(h.notices.length, 1);
});

for (const [name, response, attempts] of [
  ['temporary server failure', () => 503, 2],
  ['permanent unknown receipt', () => 404, 1],
  ['unavailable network', () => { throw Error('disconnected'); }, 2],
]) {
  test(name + ' does not suppress a formal notification or fabricate a click', async () => {
    const h = handset({ network: response });
    await h.push(pushMessage());
    assert.equal(h.notices.length, 1);
    assert.equal(h.stages.filter(s => s.stage === 'received').length, attempts);
    assert.equal(h.stages.filter(s => s.stage === 'displayed').length, attempts);
    assert.ok(h.stages.every(s => s.url.endsWith('/order-receipt') && s.stage !== 'seen'));
  });
}

test('failed show is not cached as completed and a later attempt can display', async () => {
  let blocked = true;
  const h = handset({ display: () => { if (blocked) throw Error('show failed'); } });
  await h.push(pushMessage());
  assert.equal(h.notices.length, 0);
  assert.ok(h.stages.some(s => s.stage === 'display-error'));
  blocked = false;
  await h.push(pushMessage());
  assert.equal(h.notices.length, 1);
  assert.ok(h.stages.every(s => s.stage !== 'duplicate'));
});

for (const [expected, list] of [
  ['no', async () => [{ tag: 'another-revision' }]],
  ['unknown', async () => { throw Error('list unavailable'); }],
]) {
  test('browser list reports ' + expected + ' without overriding display or inferring a click', async () => {
    const h = handset({ list });
    await h.push(pushMessage());
    assert.equal(h.stages.find(s => s.stage === 'displayed').listed, expected);
    assert.ok(h.stages.every(s => s.stage !== 'seen'));
    await h.click(h.notices[0]);
    assert.ok(h.stages.some(s => s.stage === 'seen'));
  });
}

test('legacy payload without tracking and later tracked revision both remain displayable', async () => {
  const h = handset(), legacy = pushMessage();
  delete legacy.orderReceipt;
  await h.push(legacy);
  assert.equal(h.stages.length, 0);
  await h.push(pushMessage('revision-b'));
  assert.equal(h.notices.length, 2);
  assert.equal(h.stages.filter(s => s.stage === 'displayed').length, 1);
});

test('unavailable CacheStorage still permits display and its receipt', async () => {
  const h = handset({ openCache: async () => { throw Error('unavailable'); } });
  await h.push(pushMessage());
  assert.equal(h.notices.length, 1);
  assert.equal(h.stages.find(s => s.stage === 'displayed').listed, 'yes');
});

test('single handset test and real order use separate tags and receipt routes even with identical IDs', async () => {
  const h = handset(), formal = pushMessage(), test = formal.orderReceipt;
  await h.push({ title: 'Test', body: 'Test device only', tag: 'ccx-phone-test-' + test.id, test });
  await h.push(formal);
  assert.deepEqual(h.notices.map(n => n.tag), ['ccx-phone-test-' + test.id, formal.tag]);
  assert.deepEqual(h.stages.filter(s => s.stage === 'displayed').map(s => new URL(s.url).pathname),
    ['/phone-test/receipt', '/order-receipt']);
});

test('full cache after successful display does not reject the push or repeat its banner', async () => {
  const h = handset({ writeCache: async () => { throw Error('quota'); } });
  await h.push(pushMessage());
  await h.push(pushMessage());
  await h.push(pushMessage('revision-b'));
  assert.deepEqual(h.notices.map(n => n.tag), ['count-demo/revision-a', 'count-demo/revision-b']);
  assert.equal(h.stages.filter(s => s.stage === 'duplicate').length, 1);
});

test('recovered storage persists both the earlier unsaved tag and the new revision across a restart', async () => {
  let full = true;
  const storage = new Map();
  const h = handset({ storage, writeCache: async (key, value) => {
    if (full) throw Error('quota');
    storage.set(key, value.clone());
  } });
  await h.push(pushMessage());
  full = false;
  await h.push(pushMessage('revision-b'));
  const restarted = handset({ storage });
  await restarted.push(pushMessage());
  await restarted.push(pushMessage('revision-b'));
  assert.equal(restarted.notices.length, 0);
  assert.equal(restarted.stages.filter(s => s.stage === 'duplicate').length, 2);
});

test('a transient cache read error cannot replace previously saved notification history', async () => {
  let readable = false;
  const storage = new Map(), before = handset({ storage });
  await before.push(pushMessage());
  const h = handset({ storage, readCache: async key => {
    if (!readable) throw Error('temporary storage error');
    return storage.get(key)?.clone();
  } });
  await h.push(pushMessage('revision-b'));
  readable = true;
  await h.push(pushMessage('revision-c'));
  const restarted = handset({ storage });
  for (const revision of ['revision-a', 'revision-b', 'revision-c']) await restarted.push(pushMessage(revision));
  assert.equal(restarted.notices.length, 0);
});

test('an old unreadable tag list is replaced after a new tag is saved', async () => {
  const storage = new Map([['https://shop.example.invalid/ordering/recent-notifications', new Response('invalid JSON')]]);
  await handset({ storage }).push(pushMessage());
  const restarted = handset({ storage });
  await restarted.push(pushMessage());
  assert.equal(restarted.notices.length, 0);
});

test('a damaged entry in an older tag list does not hide valid entries or erase their history', async () => {
  const key = 'https://shop.example.invalid/ordering/recent-notifications';
  const message = pushMessage();
  const storage = new Map([[key, new Response(JSON.stringify([null, { tag: message.tag, at: Date.now() }]))]]);
  const h = handset({ storage });
  await h.push(message);
  await h.push(pushMessage('revision-b'));
  assert.deepEqual(h.notices.map(n => n.tag), ['count-demo/revision-b']);
  const restarted = handset({ storage });
  await restarted.push(message);
  await restarted.push(pushMessage('revision-b'));
  assert.equal(restarted.notices.length, 0);
});

for (const stall of ['list','displayed','duplicate','display-error']) {
  test('next revision displays while previous '+stall+' is pending', {timeout:4000}, async()=>{
    const entered=Promise.withResolvers(),release=Promise.withResolvers(),second=Promise.withResolvers();
    const wait=()=>{entered.resolve();return release.promise;};
    const h=handset({
      network: entry=>entry.stage===stall?wait():204,
      list: async({tag})=>{if(stall==='list'&&tag.endsWith('first'))await wait();return [{tag}];},
      display: tag=>{
        if(tag.endsWith('second'))second.resolve();
        if(stall==='display-error'&&tag.endsWith('first'))throw Error('mock display error');
      }
    });
    if(stall==='duplicate')await h.push(pushMessage('first'));
    const previous=h.push(pushMessage('first'));
    await entered.promise;
    const next=h.push(pushMessage('second'));
    try{await second.promise;}finally{release.resolve(204);}
    await Promise.all([previous,next]);
    assert.ok(h.notices.some(n=>n.tag.endsWith('second')));
  });
}

test('unresponsive browser list reports an unknown result after the display call', {timeout:5000}, async()=>{
  const h=handset({list:()=>new Promise(()=>{})});
  // Node's AbortSignal deadline is unref'ed; an actual extendable push event keeps the worker alive.
  const keeper=setTimeout(()=>{},4500);
  try{await h.push(pushMessage());}finally{clearTimeout(keeper);}
  assert.equal(h.notices.length,1);
  assert.ok(h.stages.some(s=>s.stage==='displayed'&&s.listed==='unknown'));
});
