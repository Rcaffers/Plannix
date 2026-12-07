import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import test from 'node:test';
import { buildMorningSummary } from '../../src/utils/morningSummary.js';
import { createMorningSummaryDelivery, summaryPayload } from '../morningSummary/delivery.js';
import { createMorningSummaryDetailService } from '../morningSummary/detail.js';

const script = readFileSync(new URL('../../public/push-sw.js', import.meta.url), 'utf8');
const consoleScript = readFileSync(new URL('../../docs/notification-worker-capability-check.md', import.meta.url), 'utf8')
  .match(/```js\n([\s\S]*?)\n```/)[1];
const lockConsoleScript = readFileSync(new URL('../../docs/notification-worker-lock-probe.md', import.meta.url), 'utf8')
  .match(/```js\n([\s\S]*?)\n```/)[1];
function worker(features = {}, timers = {}) {
  const listeners = new Map(); const notifications = []; const opened = [];
  const self = { location: { origin: 'https://plannix.example.test' },
    addEventListener: (name, handler) => listeners.set(name, handler),
    registration: { showNotification: async (...args) => notifications.push(args) },
    clients: { matchAll: async () => [], openWindow: async url => opened.push(url) },
    ...features };
  vm.runInNewContext(script, { self, URL, AbortController, setTimeout, clearTimeout, ...timers });
  return { listeners, notifications, opened };
}
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
function lockManager() {
  let held = false;
  const pending = [];
  const drain = () => {
    if (held || !pending.length) return;
    const next = pending.shift();
    if (next.signal?.aborted) { next.reject(new Error('aborted')); drain(); return; }
    held = true;
    Promise.resolve().then(() => next.task({ name:'plannix-push-device' }))
      .then(next.resolve, next.reject).finally(() => { held = false; drain(); });
  };
  return {
    request(name, options, task) {
      assert.equal(name,'plannix-push-device');
      return new Promise((resolve,reject) => {
        const entry = { signal:options.signal, task, resolve, reject };
        pending.push(entry);
        options.signal?.addEventListener('abort', () => {
          const index = pending.indexOf(entry);
          if (index !== -1) { pending.splice(index,1); reject(new Error('aborted')); }
        }, { once:true });
        drain();
      });
    },
    state:() => ({ held, pending:pending.length }),
    query:async () => ({ held:held ? [{name:'plannix-push-device'}] : [],
      pending:pending.map(() => ({name:'plannix-push-device'})) }),
  };
}
async function until(condition) {
  for (let attempt=0;attempt<100;attempt++) {
    if (condition()) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  throw new Error('Expected lock transition was not observed.');
}
function probe(w, source = { type:'window', url:'https://plannix.example.test/notifications' }) {
  const phases = [];
  let job; let closed = false;
  const port = { postMessage:value => phases.push(value.phase), close:() => { closed = true; } };
  w.listeners.get('message')({ data:{type:'plannix-worker-lock-probe',version:1},
    source, ports:[port], waitUntil:value => { job = value; } });
  return { phases, port, job, closed:() => closed,
    release:() => port.onmessage?.({data:{phase:'release'}}) };
}
test('lock probe serializes page-held then worker-held orders with terminal release acknowledgements', async () => {
  const locks = lockManager();
  const w = worker({ navigator:{locks} });
  const pageRelease = deferred();
  const pageHolding = locks.request('plannix-push-device',{},async () => pageRelease.promise);
  await until(() => locks.state().held);
  const first = probe(w);
  await until(() => locks.state().pending === 1);
  assert.deepEqual(first.phases,['queued']);
  pageRelease.resolve();
  await pageHolding;
  await until(() => first.phases.includes('entered'));
  first.release();
  await first.job;
  assert.deepEqual(first.phases,['queued','entered','released']);
  assert.equal(first.closed(),true);
  assert.deepEqual(locks.state(),{held:false,pending:0});
  const second = probe(w);
  await until(() => second.phases.includes('entered'));
  let pageEntered = false;
  const pageWaiting = locks.request('plannix-push-device',{},async () => { pageEntered = true; });
  await until(() => locks.state().pending === 1);
  assert.equal(pageEntered,false);
  second.release();
  await second.job;
  await pageWaiting;
  assert.deepEqual(second.phases,['queued','entered','released']);
  assert.equal(pageEntered,true);
  assert.deepEqual(locks.state(),{held:false,pending:0});
  assert.equal(w.notifications.length,0);
});
test('worker activation requires an explicit same-origin window message', async () => {
  let requests = 0;
  const w = worker({ skipWaiting:async () => { requests++; },
    indexedDB:{open() {throw Error('update read selector storage');}},
    fetch() {throw Error('update made a network request');},
    registration:{showNotification() {throw Error('update displayed notification');},
      pushManager:{getSubscription() {throw Error('update read subscription');}}} });
  const message = w.listeners.get('message');
  const acknowledgements = [];
  const port = {postMessage:value => acknowledgements.push(value)};
  const send = (source, ports=[port]) => {
    let work;
    message({data:{type:'plannix-activate-push-update',version:1},source,ports,
      waitUntil:value => {work=value;}});
    return work;
  };
  assert.equal(requests,0,'install does not activate automatically');
  assert.equal(w.listeners.has('install'),false);
  assert.equal(w.listeners.has('activate'),false);
  assert.equal(send({type:'window',url:'https://other.example.test/' }),undefined);
  assert.equal(send({type:'worker',url:'https://plannix.example.test/' }),undefined);
  assert.equal(send({type:'window',url:'https://plannix.example.test/' },[]),undefined);
  assert.equal(requests,0);
  await send({type:'window',url:'https://plannix.example.test/notifications'});
  assert.equal(requests,1);
  assert.equal(acknowledgements.length,1);
  assert.equal(acknowledgements[0].accepted,true);
});
test('lock probe rejects foreign clients and missing ports without lock or notification work', () => {
  let claims=0;
  const w = worker({ navigator:{locks:{ request() {claims++;} }},
    indexedDB:{open() {throw new Error('storage accessed');}},
    registration:{showNotification() {throw new Error('display attempted');},
      pushManager:{getSubscription() {throw new Error('subscription accessed');}}},
    fetch() {throw new Error('network accessed');} });
  const foreign = probe(w,{type:'window',url:'https://other.example.test/'});
  assert.equal(foreign.job,undefined);
  assert.equal(probe(w,{type:'worker',url:'https://plannix.example.test/'}).job,undefined);
  assert.equal(probe(w,{type:'window',url:'not a URL'}).job,undefined);
  w.listeners.get('message')({data:{type:'plannix-worker-lock-probe',version:1},
    source:{type:'window',url:'https://plannix.example.test/'},ports:[],
    waitUntil() {throw new Error('missing port accepted');}});
  assert.equal(claims,0);
  assert.equal(w.notifications.length,0);
});
test('lock probe deadline aborts queued work, closes the port and ignores late acquisition', async () => {
  let expire; let lateTask; let aborted = false;
  const w = worker({navigator:{locks:{request(_name,{signal},task) {
    lateTask = task;
    signal.addEventListener('abort',() => {aborted = true;});
    return new Promise(() => {});
  }}}}, {setTimeout:callback => {expire=callback;return 1;},clearTimeout() {}});
  const p = probe(w);
  assert.deepEqual(p.phases,['queued']);
  expire();
  await p.job;
  assert.equal(aborted,true);
  assert.equal(p.closed(),true);
  assert.deepEqual(p.phases,['queued']);
  await lateTask({name:'plannix-push-device'});
  assert.deepEqual(p.phases,['queued']);
});
test('lock probe bounds an entered hold without a release message', async () => {
  let expire;
  const locks = lockManager();
  const w = worker({navigator:{locks}},
    {setTimeout:callback => {expire=callback;return 1;},clearTimeout() {}});
  const p = probe(w);
  await until(() => p.phases.includes('entered'));
  assert.equal(locks.state().held,true);
  expire();
  await p.job;
  await until(() => !locks.state().held);
  assert.deepEqual(p.phases,['queued','entered']);
  assert.equal(p.closed(),true);
});
test('lock probe releases on message error and rejects a concurrent probe', async () => {
  const locks = lockManager();
  const w = worker({navigator:{locks}});
  const first = probe(w);
  await until(() => first.phases.includes('entered'));
  const second = probe(w);
  await second.job;
  assert.deepEqual(second.phases,['inconclusive']);
  first.port.onmessageerror();
  await first.job;
  assert.deepEqual(first.phases,['queued','entered','released']);
  assert.deepEqual(locks.state(),{held:false,pending:0});
});
test('documented page Console runner proves both lock orders with worker acknowledgements', async () => {
  const locks = lockManager();
  const w = worker({navigator:{locks}});
  const output = [];
  const pending = [];
  class Channel {
    constructor() {
      const left = {closed:false};
      const right = {closed:false};
      left.postMessage = data => { if (!right.closed) queueMicrotask(() => right.onmessage?.({data})); };
      right.postMessage = data => { if (!left.closed) queueMicrotask(() => left.onmessage?.({data})); };
      left.close = () => { left.closed=true; };
      right.close = () => { right.closed=true; };
      this.port1=left; this.port2=right;
    }
  }
  const active = {postMessage(data,ports) {
    w.listeners.get('message')({data,ports,
      source:{type:'window',url:'https://plannix.example.test/notifications'},
      waitUntil:job => pending.push(job)});
  }};
  await vm.runInNewContext(lockConsoleScript, {
    navigator:{locks,serviceWorker:{getRegistration:async () => ({active})}},
    MessageChannel:Channel,AbortController,setTimeout,clearTimeout,
    console:{log:value => output.push(value)},
  });
  await Promise.all(pending);
  assert.deepEqual(JSON.parse(JSON.stringify(output)),
    [{workerBehindPage:true,pageBehindWorker:true}]);
  assert.deepEqual(locks.state(),{held:false,pending:0});
  assert.equal(w.notifications.length,0);
});
test('documented Console runner treats a missing worker acknowledgement as inconclusive', async () => {
  const locks = lockManager();
  const output = [];
  let expire;
  let posted = false;
  class Channel {
    constructor() {
      this.port1 = {close() {},postMessage() {}};
      this.port2 = {close() {}};
    }
  }
  const run = vm.runInNewContext(lockConsoleScript, {
    navigator:{locks,serviceWorker:{getRegistration:async () => ({
      active:{postMessage() { posted=true; }},
    })}},
    MessageChannel:Channel,AbortController,
    setTimeout:(callback,delay) => {
      if (delay === 12000) expire=callback;
      return setTimeout(callback,delay === 12000 ? 60000 : delay);
    },
    clearTimeout,
    console:{log:value => output.push(value)},
  });
  await until(() => posted);
  expire();
  await run;
  assert.deepEqual(JSON.parse(JSON.stringify(output)),[{inconclusive:true}]);
  await until(() => !locks.state().held && locks.state().pending === 0);
});
test('valid lock probe never accesses notification data, storage or network', async () => {
  const locks = lockManager();
  const w = worker({navigator:{locks},
    indexedDB:{open() {throw new Error('storage accessed');}},
    registration:{showNotification() {throw new Error('display attempted');},
      pushManager:{getSubscription() {throw new Error('subscription accessed');}}},
    fetch() {throw new Error('network accessed');}});
  const p = probe(w);
  await until(() => p.phases.includes('entered'));
  p.release();
  await p.job;
  assert.deepEqual(p.phases,['queued','entered','released']);
  assert.deepEqual(locks.state(),{held:false,pending:0});
});
test('capability diagnostic reads only worker API presence and returns four booleans', () => {
  let subscriptionReads = 0; let storageReads = 0;
  const w = worker({
    navigator: { locks: { request() {} } },
    indexedDB: { open() { storageReads++; } },
    crypto: { subtle: { digest() {} } },
    registration: { showNotification() { throw Error('displayed'); },
      pushManager: { getSubscription() { subscriptionReads++; } } },
  });
  const replies = [];
  w.listeners.get('message')({
    data: { type: 'plannix-worker-capabilities', version: 1, secret: 'not echoed' },
    source: { type: 'window', url: 'https://plannix.example.test/settings/notifications?private=value' },
    ports: [{ postMessage: reply => replies.push(reply) }],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(replies)), [{
    webLocks: true, indexedDB: true, cryptoSubtle: true, pushSubscriptionAccess: true,
  }]);
  assert.equal(subscriptionReads, 0);
  assert.equal(storageReads, 0);
  assert.equal(w.notifications.length, 0);
  const absent = worker();
  const absentReplies = [];
  absent.listeners.get('message')({ data: { type: 'plannix-worker-capabilities', version: 1 },
    source: { type: 'window', url: 'https://plannix.example.test/' },
    ports: [{ postMessage: reply => absentReplies.push(reply) }] });
  assert.deepEqual(JSON.parse(JSON.stringify(absentReplies)), [{
    webLocks: false, indexedDB: false, cryptoSubtle: false, pushSubscriptionAccess: false,
  }]);
});
test('capability diagnostic ignores missing ports and non-origin or non-window clients', () => {
  const w = worker(); const replies = [];
  const send = (source, ports = [{ postMessage: reply => replies.push(reply) }], version = 1) =>
    w.listeners.get('message')({ data: { type: 'plannix-worker-capabilities', version }, source, ports });
  send({ type: 'window', url: 'https://plannix.example.test/' }, []);
  send({ type: 'window', url: 'https://plannix.example.test/' }, [{ postMessage() {} }, { postMessage() {} }]);
  send({ type: 'window', url: 'https://other.example.test/' });
  send({ type: 'worker', url: 'https://plannix.example.test/' });
  send({ type: 'window', url: 'not a URL' });
  send(null);
  send({ type: 'window', url: 'https://plannix.example.test/' }, undefined, 2);
  assert.equal(replies.length, 0);
  assert.doesNotThrow(() => w.listeners.get('message')({
    data: { type: 'plannix-worker-capabilities', version: 1 },
    source: { type: 'window', url: 'https://plannix.example.test/' },
    ports: [{ postMessage() { throw Error('closed port'); } }],
  }));
  assert.equal(w.notifications.length, 0);
});
test('copyable Console probe reports an unanswered worker as unverified and ignores late registration', async () => {
  let resolveRegistration; let expire; let postCount = 0;
  const registration = new Promise(resolve => { resolveRegistration = resolve; });
  const output = [];
  class Channel {
    constructor() {
      this.port1 = { close() {} };
      this.port2 = { close() {} };
    }
  }
  vm.runInNewContext(consoleScript, {
    navigator: { serviceWorker: { getRegistration: () => registration } },
    MessageChannel: Channel,
    setTimeout: callback => { expire = callback; return 1; },
    clearTimeout() {},
    console: { log: value => output.push(value) },
  });
  expire();
  assert.deepEqual(JSON.parse(JSON.stringify(output)), [{ verified: false }]);
  resolveRegistration({ active: { postMessage() { postCount++; } } });
  await registration;
  await Promise.resolve();
  assert.equal(postCount, 0);
  assert.equal(output.length, 1);
});
test('copyable Console probe accepts only the four worker booleans', async () => {
  const output = []; let channel;
  class Channel {
    constructor() {
      this.port1 = { close() {}, onmessage: null };
      this.port2 = { close() {} };
      channel = this;
    }
  }
  vm.runInNewContext(consoleScript, {
    navigator: { serviceWorker: { getRegistration: async () => ({ active: {
      postMessage(message, ports) {
        assert.deepEqual(JSON.parse(JSON.stringify(message)),
          { type: 'plannix-worker-capabilities', version: 1 });
        assert.equal(ports[0], channel.port2);
        channel.port1.onmessage({ data: { webLocks: true, indexedDB: true,
          cryptoSubtle: false, pushSubscriptionAccess: true } });
      },
    } }) } },
    MessageChannel: Channel,
    setTimeout: () => 1,
    clearTimeout() {},
    console: { log: value => output.push(value) },
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(JSON.parse(JSON.stringify(output)), [{ webLocks: true,
    indexedDB: true, cryptoSubtle: false, pushSubscriptionAccess: true }]);
});
test('worker ignores malformed or unapproved payloads and displays only generic test content', async () => {
  const w = worker(); const jobs = [];
  for (const payload of [{ type: 'other', version: 1, title: 'private' }, { type: 'plannix-test', version: 1, url: 'https://evil.test' }, { type: 'plannix-test', version: 1 }]) {
    w.listeners.get('push')({ data: { json: () => payload }, waitUntil: job => jobs.push(job) });
  }
  await Promise.all(jobs);
  assert.equal(w.notifications.length, 1);
  assert.equal(w.notifications[0][0], 'Plannix test notification');
  assert.doesNotMatch(JSON.stringify(w.notifications), /private|evil/);
});
test('click opens only same-origin notification settings and ignores notification-supplied URL', async () => {
  const w = worker(); let closed = false; let job;
  w.listeners.get('notificationclick')({ notification: { data: { url: 'https://evil.test' }, close: () => { closed = true; } }, waitUntil: value => { job = value; } });
  await job;
  assert.equal(closed, true);
  assert.deepEqual(w.opened, ['https://plannix.example.test/settings/notifications']);
});
test('click focuses an existing same-origin page and falls back if navigation fails', async () => {
  const w = worker(); let focused = 0; let job;
  const client = { url: 'https://plannix.example.test/timetable', navigate: async url => {
    assert.equal(url, 'https://plannix.example.test/settings/notifications');
    return { focus: async () => { focused++; } };
  } };
  const context = { self: { location: { origin: 'https://plannix.example.test' }, addEventListener: (name, handler) => w.listeners.set(name, handler),
    clients: { matchAll: async () => [client], openWindow: async url => w.opened.push(url) } },
    URL, AbortController, setTimeout, clearTimeout };
  vm.runInNewContext(script, context);
  w.listeners.get('notificationclick')({ notification: { close() {} }, waitUntil: value => { job = value; } });
  await job;
  assert.equal(focused, 1);
  assert.equal(w.opened.length, 0);
  client.navigate = async () => { throw Error('closed tab'); };
  w.listeners.get('notificationclick')({ notification: { close() {} }, waitUntil: value => { job = value; } });
  await job;
  assert.deepEqual(w.opened, ['https://plannix.example.test/settings/notifications']);
});

test('versioned summary payload opens only a locally constructed authenticated day link', async () => {
  const w = worker(); let job;
  const notificationRef = 'cb000000-0000-4000-8000-000000000010';
  const payload = { type: 'plannix-morning-summary', version: 1, notificationRef,
    title: 'Your Plannix day', body: 'Open Plannix to view your morning summary.' };
  w.listeners.get('push')({ data: { json: () => payload }, waitUntil: value => { job = value; } });
  await job;
  assert.equal(w.notifications[0][0], 'Your Plannix day');
  assert.equal(w.notifications[0][1].body, 'Open Plannix to view your morning summary.');
  w.listeners.get('notificationclick')({ notification: { data: w.notifications[0][1].data, close() {} },
    waitUntil: value => { job = value; } });
  await job;
  assert.equal(w.opened[0], `https://plannix.example.test/settings/notifications?summaryRef=${notificationRef}`);
  for (const invalid of [{ ...payload, date: '2026-10-05' }, { ...payload, path: 'https://evil.test' },
    { ...payload, notificationRef: 'invalid' }, { ...payload, body: 'P1 7A: Fractions' },
    { ...payload, title: 'Private lesson' }]) {
    w.listeners.get('push')({ data: { json: () => invalid }, waitUntil: () => { throw Error('invalid push accepted'); } });
  }
  assert.equal(w.notifications.length, 1);
});

test('the scheduler payload reaches a cold worker and retains generic fallback before display', async () => {
  const notificationRef = 'cf000000-0000-4000-8000-000000000003';
  const wire = JSON.stringify(summaryPayload({ date:'2026-11-17',
    lessons:[{period:'P1',className:'Synthetic class',title:'Lesson',isPpa:false}],
    events:[{title:'Synthetic event'}] }, notificationRef));
  const w = worker(); // No selector storage or detail APIs on this cold start.
  let job;
  w.listeners.get('push')({ data:{json:() => JSON.parse(wire)}, waitUntil:value => {job=value;} });
  assert.ok(job,'the scheduled payload must be retained by pushEvent.waitUntil');
  await job;
  assert.equal(w.notifications.length,1);
  assert.equal(w.notifications[0][1].body,'Open Plannix to view your morning summary.');
  assert.doesNotMatch(JSON.stringify(w.notifications),/Synthetic class|Synthetic event/);
});

test('a rejected generic OS display is not counted as a displayed notification', async () => {
  let attempts = 0;
  const w = worker({ registration:{showNotification:async () => {
    attempts++;
    throw new Error('synthetic display rejection');
  }} });
  const payload = summaryPayload({date:'2026-11-17',lessons:[{period:'P1'}],events:[]},
    'cf000000-0000-4000-8000-000000000003');
  let job;
  w.listeners.get('push')({data:{json:() => payload},waitUntil:value => {job=value;}});
  await assert.rejects(job,/synthetic display rejection/);
  assert.equal(attempts,1,'a failed display is not replayed');
});

function detailFixture({ fetchImpl, showImpl, locks, timerImpl = setTimeout,
  clearTimerImpl = clearTimeout } = {}) {
  const listeners = new Map();
  const shown = [];
  const selector = { sessionName:'__Host-plannix-s-2',
    installationVersion:'cf000000-0000-4000-8000-000000000001',
    policyVersion:'cf000000-0000-4000-8000-000000000002' };
  let state = {epoch:1,selector};
  const database = { close() {}, transaction() {
    const tx = {objectStore: () => ({
      get() {
        const request = {result:state};
        queueMicrotask(() => { request.onsuccess(); queueMicrotask(() => tx.oncomplete()); });
        return request;
      }, put(next) { state = next; },
    })};
    return tx;
  }};
  const indexedDB = {open() {
    const request = {result:database};
    queueMicrotask(() => request.onsuccess());
    return request;
  }};
  const self = { location:{origin:'https://plannix.example.test'}, crypto:webcrypto,
    navigator:{locks:locks || {request:async (_name,_options,task) => task({})}},
    fetch:fetchImpl || (async input => {
      const path = new URL(input).pathname;
      if (path.endsWith('detail-display-config')) return Response.json({enabled:true});
      if (path.endsWith('/status')) return Response.json({authenticated:true,
        sessionName:selector.sessionName});
      return Response.json({date:'2026-11-03',week:'A',lessons:[{period:'P1',
        className:'Synthetic class',title:'Synthetic lesson',isPpa:false}],
        events:[],lessonDetailsIncluded:true,eventTitlesIncluded:false});
    }),
    addEventListener:(name,handler) => listeners.set(name,handler),
    registration:{pushManager:{getSubscription:async () => ({endpoint:'https://push.example.test/device'})},
      showNotification:async (...args) => {
        shown.push(args);
        if (showImpl) return showImpl(...args);
      }},
    clients:{matchAll:async () => [],openWindow:async () => {}},
  };
  vm.runInNewContext(script,{self,URL,indexedDB,AbortController,setTimeout:timerImpl,
    clearTimeout:clearTimerImpl,
    TextEncoder,TextDecoder,Uint8Array,Response,Number,queueMicrotask});
  const payload = {type:'plannix-morning-summary',version:1,
    notificationRef:'cf000000-0000-4000-8000-000000000003',
    title:'Your Plannix day',body:'Open Plannix to view your morning summary.'};
  return {shown,payload,listeners,state:() => state,setState:value => { state=value; },
    deliver(value=payload) { let job; listeners.get('push')({data:{json:() => value},waitUntil:pending => {job=pending;}}); return job; }};
}

test('worker uses fresh session and authorization before one detailed display', async () => {
  const paths = [];
  const h = detailFixture({fetchImpl:async (input,init) => {
    const path = new URL(input).pathname;
    paths.push([path,init.headers]);
    if (path.endsWith('detail-display-config')) return Response.json({enabled:true});
    if (path.endsWith('/status')) return Response.json({authenticated:true,
      sessionName:'__Host-plannix-s-2'});
    return Response.json({date:'2026-11-03',week:'A',lessons:[{period:'P1',
      className:'Synthetic class',title:'Synthetic lesson',isPpa:false}],
      events:[{title:'Private event'},{title:'Second event'}],lessonDetailsIncluded:true,eventTitlesIncluded:true});
  }});
  await h.deliver();
  assert.equal(h.shown.length,1);
  assert.equal(h.shown[0][1].body,
    'P1: Synthetic class — Synthetic lesson\nPrivate event\nSecond event');
  assert.equal(paths.length,3);
  assert.equal(paths[2][1]['X-Plannix-Expected-Session'],'__Host-plannix-s-2');
  assert.equal(h.state().selector.sessionName,'__Host-plannix-s-2');
});

test('event-only detail displays titles without any lesson text', async () => {
  const h = detailFixture({ fetchImpl:async input => {
    const path = new URL(input).pathname;
    if (path.endsWith('detail-display-config')) return Response.json({enabled:true});
    if (path.endsWith('/status')) return Response.json({authenticated:true,
      sessionName:'__Host-plannix-s-2'});
    return Response.json({date:'2026-11-03',week:'A',lessons:[],events:[{title:'Synthetic event'}],
      lessonDetailsIncluded:false,eventTitlesIncluded:true});
  } });
  await h.deliver();
  assert.equal(h.shown.length,1);
  assert.equal(h.shown[0][1].body,'Synthetic event');
  assert.doesNotMatch(JSON.stringify(h.shown),/Synthetic lesson|Synthetic class/);
});

test('embedded field whitespace cannot create extra period or event lines', async () => {
  const h = detailFixture({ fetchImpl:async input => {
    const path = new URL(input).pathname;
    if (path.endsWith('detail-display-config')) return Response.json({enabled:true});
    if (path.endsWith('/status')) return Response.json({authenticated:true,
      sessionName:'__Host-plannix-s-2'});
    return Response.json({date:'2026-11-03',week:'A',lessons:[
      {period:'P1',className:'Synthetic\n class',title:'Lesson\tname',isPpa:false},
      {period:'P2',className:null,title:'',isPpa:true}],
    events:[{title:'First\nevent'},{title:'Second\r\nevent'}],
    lessonDetailsIncluded:true,eventTitlesIncluded:true});
  } });
  await h.deliver();
  assert.equal(h.shown.length,1);
  assert.equal(h.shown[0][1].body,
    'P1: Synthetic class — Lesson name\nP2: PPA\nFirst event\nSecond event');
});

test('real summary, detail service and worker display ordinary lessons and PPA without unconsented events', async () => {
  const userId = 'cf000000-0000-4000-8000-000000000011';
  const sessionId = 'cf000000-0000-4000-8000-000000000012';
  const yearId = 'cf000000-0000-4000-8000-000000000013';
  const weekId = 'cf000000-0000-4000-8000-000000000014';
  const date = '2026-11-02';
  const snapshot = {
    source:'legacy', sourceDecision:{contractVersion:3,state:'not_activated',active:false,
      lessons:[],academicYearId:yearId,weekStartDate:date},
    date, year: { id:yearId, startDate:'2026-09-01', endDate:'2027-07-31', holidays:[] },
    dated: { weekStartDate:date, repeatingWeekId:weekId, sessions:[
      { day:0, periodId:'one', classId:'class-a', title:'Fractions' },
      { day:0, periodId:'three', classId:'class-a', title:'Geometry' },
      { day:0, periodId:'four', classId:'class-a', title:'Algebra' },
    ] },
    periods: [
      { id:'one', type:'teaching', order:1, startTime:'09:00', endTime:'10:00' },
      { id:'two', type:'teaching', order:2, startTime:'10:15', endTime:'11:15' },
      { id:'three', type:'teaching', order:3, startTime:'11:30', endTime:'12:30' },
      { id:'four', type:'teaching', order:4, startTime:'13:00', endTime:'14:00' },
      { id:'five', type:'teaching', order:5, startTime:'14:15', endTime:'15:15' },
    ],
    classes:[{ id:'class-a', name:'Synthetic class' }], weeks:[{ id:weekId, code:'A' }],
    events:[{ id:'event-a', date, title:'Synthetic event', startTime:null, endTime:null }],
  };
  const canonical = buildMorningSummary(snapshot);
  assert.deepEqual(canonical.lessons.map(lesson => [lesson.period, lesson.className, lesson.isPpa]), [
    ['P1','Synthetic class',false], ['P2',null,true], ['P3','Synthetic class',false],
    ['P4','Synthetic class',false], ['P5',null,true],
  ]);
  const config = { supabaseUrl:'https://example.test', supabaseSecretKey:'synthetic',
    morningSummaryPilotUserId:userId };
  const delivery = createMorningSummaryDelivery({ config, createClientImpl:() => ({
    rpc:async name => {
      assert.equal(name,'plannix_morning_summary_notification_snapshot');
      return { data:snapshot, error:null };
    },
  }) });
  let authorizations = 0; let detailResponse;
  const detail = createMorningSummaryDetailService({ config, delivery,
    createClientImpl:() => ({ rpc:async name => {
      assert.equal(name,'plannix_authorize_morning_summary_detail_v2');
      authorizations++;
      return { data:{ ownerId:userId, lessonDetailConsent:true,
        eventTitleConsent:false }, error:null };
    } }),
  });
  const h = detailFixture({ fetchImpl:async (input, init) => {
    const path = new URL(input).pathname;
    if (path.endsWith('detail-display-config')) return Response.json({ enabled:true });
    if (path.endsWith('/status')) return Response.json({ authenticated:true,
      sessionName:'__Host-plannix-s-2' });
    detailResponse = await detail.resolve({ userId, sessionId,
      endpointHash:init.headers['X-Plannix-Installation-Hash'],
      installationVersion:init.headers['X-Plannix-Installation-Version'],
      detailPolicyVersion:init.headers['X-Plannix-Detail-Policy-Version'],
      notificationRef:init.headers['X-Plannix-Notification-Reference'] });
    return Response.json(detailResponse);
  } });
  await h.deliver();
  assert.equal(authorizations,2);
  assert.deepEqual(detailResponse.lessons, canonical.lessons.map(lesson => ({
    period:lesson.period, className:lesson.className, title:lesson.title, isPpa:lesson.isPpa,
  })));
  assert.deepEqual(detailResponse.events, []);
  assert.equal(detailResponse.eventTitlesIncluded,false);
  assert.equal(detailResponse.lessonDetailsIncluded,true);
  assert.equal(h.shown.length,1);
  assert.equal(h.shown[0][0],'Your Plannix day');
  assert.equal(h.shown[0][1].body,
    'P1: Synthetic class — Fractions\nP2: PPA\nP3: Synthetic class — Geometry\nP4: Synthetic class — Algebra\nP5: PPA');
  assert.doesNotMatch(JSON.stringify(h.shown),/Synthetic event/);
});

test('five long periods remain represented within a bounded body and malformed fifth period falls back to generic', async () => {
  const lessons = Array.from({ length:5 }, (_, index) => ({ period:`P${index + 1}`,
    className:'😀'.repeat(200), title:'🧪'.repeat(200), isPpa:false }));
  const response = {date:'2026-11-02',week:'A',lessons,events:[],
    lessonDetailsIncluded:true,eventTitlesIncluded:false};
  const responseBytes = new TextEncoder().encode(JSON.stringify(response)).length;
  assert.ok(responseBytes > 8192 && responseBytes < 16384,
    'five valid long Unicode periods exceed the old response cap but fit the new bounded cap');
  const fetchImpl = async input => {
    const path = new URL(input).pathname;
    if (path.endsWith('detail-display-config')) return Response.json({enabled:true});
    if (path.endsWith('/status')) return Response.json({authenticated:true,sessionName:'__Host-plannix-s-2'});
    return Response.json(response);
  };
  const h = detailFixture({fetchImpl});
  await h.deliver();
  assert.equal(h.shown.length,1);
  assert.equal(h.shown[0][1].body.split('\n').length,5);
  for (let period=1;period<=5;period++) assert.match(h.shown[0][1].body,new RegExp(`P${period}:`));
  assert.ok(Array.from(h.shown[0][1].body).length <= 480);
  response.lessons = [...lessons.slice(0,4),{...lessons[4],className:null}];
  const bad = detailFixture({fetchImpl});
  await bad.deliver();
  assert.equal(bad.shown.length,1);
  assert.equal(bad.shown[0][1].body,'Open Plannix to view your morning summary.');
});

test('malformed detail shapes remain generic and never display their text', async () => {
  const ordinary = { period:'P1', className:'Synthetic class', title:'Private lesson', isPpa:false };
  const invalid = [
    { lessons:[{ ...ordinary, period:1 }] },
    { lessons:[{ ...ordinary, period:'P0' }] },
    { lessons:[{ ...ordinary, period:'P1\n' }] },
    { lessons:[{ ...ordinary, className:null }] },
    { lessons:[{ period:'P1', className:'Synthetic class', title:'', isPpa:true }] },
    { lessons:[{ period:'P1', className:null, title:'Private lesson', isPpa:true }] },
    { lessons:[ordinary], events:[{ title:'Private event' }] },
    { lessons:[ordinary], lessonDetailsIncluded:false },
  ];
  for (const change of invalid) {
    const response = { date:'2026-11-02', week:'A', lessons:[ordinary],
      events:[], lessonDetailsIncluded:true, eventTitlesIncluded:false, ...change };
    const h = detailFixture({ fetchImpl:async input => {
      const path = new URL(input).pathname;
      if (path.endsWith('detail-display-config')) return Response.json({ enabled:true });
      if (path.endsWith('/status')) return Response.json({ authenticated:true,
        sessionName:'__Host-plannix-s-2' });
      return Response.json(response);
    } });
    await h.deliver();
    assert.equal(h.shown.length,1);
    assert.equal(h.shown[0][1].body,h.payload.body);
    assert.doesNotMatch(JSON.stringify(h.shown),/Private lesson|Private event/);
  }
});

test('network failure and stale selector fall back once before display', async () => {
  const failed = detailFixture({fetchImpl:async () => {throw new Error('offline');}});
  await failed.deliver();
  assert.equal(failed.shown.length,1);
  assert.equal(failed.shown[0][1].body,failed.payload.body);
  const stale = detailFixture();
  stale.setState({epoch:2,selector:null});
  await stale.deliver();
  assert.equal(stale.shown.length,1);
  assert.equal(stale.shown[0][1].body,stale.payload.body);
});

test('unsupported worker locks, changed session and pre-display timeout use generic once', async () => {
  const unsupported=detailFixture({locks:{}});
  await unsupported.deliver();
  assert.equal(unsupported.shown.length,1);
  assert.equal(unsupported.shown[0][1].body,unsupported.payload.body);
  const switched=detailFixture({fetchImpl:async input => new URL(input).pathname.endsWith('/status')
    ? Response.json({authenticated:true,sessionName:'__Host-plannix-s-3'})
    : Response.json({enabled:true})});
  await switched.deliver();
  assert.equal(switched.shown.length,1);
  assert.equal(switched.shown[0][1].body,switched.payload.body);
  const timeout=detailFixture({fetchImpl:async () => new Promise(() => {}),
    timerImpl:callback => setTimeout(callback,10)});
  await timeout.deliver();
  assert.equal(timeout.shown.length,1);
  assert.equal(timeout.shown[0][1].body,timeout.payload.body);
});

test('a non-cooperative authorization result after the pre-display deadline cannot start a second display', async () => {
  const heldConfig = deferred();
  let configRequested = false;
  const locks = lockManager();
  const timers = new Map();
  let nextTimer = 0;
  const h = detailFixture({locks,
    fetchImpl:async input => {
      const path = new URL(input).pathname;
      if (path.endsWith('detail-display-config')) { configRequested = true; await heldConfig.promise;
        return Response.json({enabled:true}); }
      if (path.endsWith('/status')) return Response.json({authenticated:true,sessionName:'__Host-plannix-s-2'});
      return Response.json({date:'2026-11-17',week:'A',lessons:[{period:'P1',
        className:'Synthetic class',title:'Synthetic lesson',isPpa:false}],events:[],
        lessonDetailsIncluded:true,eventTitlesIncluded:false});
    },
    timerImpl:(callback,delay) => {const id=++nextTimer;timers.set(id,{callback,delay});return id;},
    clearTimerImpl:id => timers.delete(id)});
  const work = h.deliver();
  await until(() => configRequested && locks.state().held);
  const deadline=[...timers.values()].find(item => item.delay===4000);
  assert.ok(deadline,'the pre-display decision must be bounded');
  deadline.callback();
  await work;
  assert.equal(h.shown.length,1);
  assert.equal(h.shown[0][1].body,h.payload.body);
  heldConfig.resolve();
  await until(() => !locks.state().held);
  assert.equal(h.shown.length,1,'late authorization cannot display details after generic fallback');
});

test('a rejected or unsettled display attempt never starts a generic second display', async () => {
  const failed = detailFixture({showImpl:async () => {throw new Error('OS rejected');}});
  await failed.deliver();
  assert.equal(failed.shown.length,1);
  const display = deferred();
  const locks = lockManager();
  const timers = new Map();
  let nextTimer = 0;
  const pending = detailFixture({showImpl:() => display.promise,locks,
    timerImpl:(callback,delay) => { const id = ++nextTimer; timers.set(id,{callback,delay}); return id; },
    clearTimerImpl:id => timers.delete(id)});
  let settled = false;
  const work = pending.deliver().finally(() => { settled = true; });
  await until(() => pending.shown.length === 1);
  assert.equal(timers.size,0,'all pre-display deadlines are cleared when OS display starts');
  assert.equal(settled,false,'push waitUntil must retain an unsettled OS display after the detail deadline');
  assert.equal(locks.state().held,true,'the device lock remains held through the display attempt');
  assert.equal(pending.shown.length,1);
  assert.notEqual(pending.shown[0][1].body,pending.payload.body);
  display.resolve();
  await work;
  await until(() => !locks.state().held);
  assert.equal(settled,true);
  assert.equal(pending.shown.length,1);
});


// This models tag replacement only; it never claims visible OS display.
function tagReplacementModel() {
  const entries = new Map();
  const newAlertRequests = [];
  return { entries, newAlertRequests, show:async (title, options) => {
    if (!entries.has(options.tag) || options.renotify === true)
      newAlertRequests.push(options.tag);
    entries.set(options.tag, {title, ...options});
  }};
}

function deliverCold(workerInstance, payload) {
  let work;
  workerInstance.listeners.get('push')({data:{json:() => payload}, waitUntil:value => {work=value;}});
  return work;
}

const nextSummaryReference = 'cf000000-0000-4000-8000-000000000004';

test('separate daily job references keep generic notifications separate without dates in their tags', async () => {
  const centre = tagReplacementModel();
  const w = worker({registration:{showNotification:centre.show}});
  const first = summaryPayload({date:'2026-12-07',lessons:[{period:'P1'}],events:[]},
    'cf000000-0000-4000-8000-000000000003');
  const second = summaryPayload({date:'2026-12-08',lessons:[{period:'P1'}],events:[]},nextSummaryReference);
  await deliverCold(w,first);
  await deliverCold(w,second);
  assert.equal(centre.entries.size,2);
  assert.equal(centre.newAlertRequests.length,2);
  for (const payload of [first,second]) {
    const shown = centre.entries.get('plannix-morning-summary-'+payload.notificationRef);
    assert.equal(shown.body,payload.body);
    assert.equal(shown.renotify,false);
    assert.equal(shown.data.notificationRef,payload.notificationRef);
    assert.doesNotMatch(shown.tag,/2026-12/);
  }
});

test('generic duplicate delivery and worker restart reuse the daily tag without renotifying', async () => {
  const centre = tagReplacementModel();
  const payload = summaryPayload({date:'2026-12-07',lessons:[{period:'P1'}],events:[]},nextSummaryReference);
  const firstWorker = worker({registration:{showNotification:centre.show}});
  await deliverCold(firstWorker,payload);
  await Promise.all([deliverCold(firstWorker,payload),deliverCold(firstWorker,payload)]);
  const restartedWorker = worker({registration:{showNotification:centre.show}});
  await deliverCold(restartedWorker,payload);
  assert.equal(centre.entries.size,1);
  assert.equal(centre.newAlertRequests.length,1);
  assert.equal([...centre.entries.values()][0].renotify,false);
});

test('detailed days remain separate and a late retry cannot replace the newer summary', async () => {
  const centre = tagReplacementModel();
  const h = detailFixture({showImpl:centre.show});
  const later = {...h.payload,notificationRef:nextSummaryReference};
  await h.deliver();
  await h.deliver(later);
  const laterEntry = centre.entries.get('plannix-morning-summary-'+nextSummaryReference);
  await h.deliver();
  assert.equal(centre.entries.size,2);
  assert.equal(centre.newAlertRequests.length,2);
  assert.equal(centre.entries.get('plannix-morning-summary-'+nextSummaryReference),laterEntry);
  assert.ok(h.shown.every(([,options]) => options.renotify === false));
  assert.ok(h.shown.every(([,options]) => options.body.startsWith('P1: Synthetic class')));
});

test('generic fallback and detailed display share one stable tag for the original summary', async () => {
  const centre = tagReplacementModel();
  const h = detailFixture({showImpl:centre.show});
  const validState = h.state();
  await h.deliver();
  h.setState({epoch:2,selector:null});
  await h.deliver();
  assert.equal(h.shown[1][1].body,h.payload.body);
  h.setState({...validState,epoch:3});
  await h.deliver();
  assert.equal(centre.entries.size,1);
  assert.equal(centre.newAlertRequests.length,1);
  assert.equal(new Set(h.shown.map(([,options]) => options.tag)).size,1);
  assert.equal(h.shown[0][1].tag,'plannix-morning-summary-'+h.payload.notificationRef);
  assert.ok(h.shown.every(([,options]) => options.renotify === false));
});

test('policy, session, network, malformed detail and timeout fallback retain the same daily tag once', async () => {
  const fixtures = [
    detailFixture({fetchImpl:async () => Response.json({enabled:false})}),
    detailFixture({fetchImpl:async () => {throw Error('offline');}}),
    detailFixture({fetchImpl:async input => new URL(input).pathname.endsWith('/status')
      ? Response.json({authenticated:true,sessionName:'__Host-plannix-s-3'})
      : Response.json({enabled:true})}),
    detailFixture({fetchImpl:async input => {
      const path = new URL(input).pathname;
      if (path.endsWith('detail-display-config')) return Response.json({enabled:true});
      if (path.endsWith('/status')) return Response.json({authenticated:true,sessionName:'__Host-plannix-s-2'});
      return Response.json({lessons:'malformed',events:[]});
    }}),
    detailFixture({fetchImpl:async () => new Promise(() => {}),timerImpl:callback => setTimeout(callback,10)}),
  ];
  for (const h of fixtures) {
    await h.deliver();
    assert.equal(h.shown.length,1);
    assert.equal(h.shown[0][1].body,h.payload.body);
    assert.equal(h.shown[0][1].tag,'plannix-morning-summary-'+h.payload.notificationRef);
    assert.equal(h.shown[0][1].renotify,false);
  }
});

test('a tag is not durable deduplication after dismissal; server receipts remain necessary', async () => {
  const centre = tagReplacementModel();
  const w = worker({registration:{showNotification:centre.show}});
  const payload = summaryPayload({date:'2026-12-07',lessons:[{period:'P1'}],events:[]},nextSummaryReference);
  await deliverCold(w,payload);
  centre.entries.clear(); // Model the operator dismissing the local entry.
  await deliverCold(w,payload);
  assert.equal(centre.entries.size,1);
  assert.equal(centre.newAlertRequests.length,2);
  assert.equal([...centre.entries.values()][0].renotify,false);
});
