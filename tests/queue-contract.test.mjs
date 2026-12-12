import test from 'node:test';
import assert from 'node:assert/strict';
import {assertDeepIdentity} from './support/identity.mjs';
import { createFileUploadQueue } from '../dist/index.js';

const file = name => new File(['x'], name, { type: 'text/plain', lastModified: 1 });
const turn = () => new Promise(resolve => setImmediate(resolve));
function transport() {
  const calls = [];
  return { calls, upload(file, context) {
    let resolve, reject;
    const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
    calls.push({ file, context, resolve, reject });
    return promise;
  }};
}
const statuses = queue => queue.getSnapshot().items.map(item => item.status);

test('waiting cancellation never starts its transport and retry waits for capacity', async () => {
  const files = ['a', 'b', 'c'].map(file), t = transport();
  const q = createFileUploadQueue({ files, concurrency: 1, upload: t.upload });
  try {
    q.uploadAll();
    const [a, b, c] = q.getSnapshot().items;
    assertDeepIdentity(t.calls.map(call => call.file), [files[0]]);
    q.cancel(b.id);
    assert.deepEqual(statuses(q), ['uploading', 'cancelled', 'queued']);
    assert.equal(q.getSnapshot().waitingCount, 1);
    q.retry(b.id);
    assert.deepEqual(statuses(q), ['uploading', 'queued', 'queued']);
    assert.equal(q.getSnapshot().waitingCount, 2);
    q.cancel(c.id);
    t.calls[0].resolve('first');
    await turn();
    assertDeepIdentity(t.calls.map(call => call.file), files.slice(0, 2));
    assert.deepEqual(statuses(q), ['uploaded', 'uploading', 'cancelled']);
    t.calls[1].resolve('second');
    await turn();
    assert.deepEqual(statuses(q), ['uploaded', 'uploaded', 'cancelled']);
    assert.equal(q.getSnapshot().activeCount, 0);
    assert.equal(q.getSnapshot().waitingCount, 0);
    assert.equal(q.getSnapshot().items[0].id, a.id);
  } finally { q.destroy(); }
});

test('reordering files preserves IDs and active progress; reduced concurrency does not abort active requests', async () => {
  const files = ['a', 'b', 'c', 'd'].map(file), t = transport();
  const q = createFileUploadQueue({ files, concurrency: 2, upload: t.upload });
  try {
    q.uploadAll();
    const original = new Map(q.getSnapshot().items.map(item => [item.file, item.id]));
    t.calls[0].context.onProgress(42);
    q.configure({ concurrency: 1, files: [files[3], files[1], files[0], files[2]] });
    assert.deepEqual(q.getSnapshot().items.map(item => item.id), [files[3], files[1], files[0], files[2]].map(f => original.get(f)));
    assert.equal(q.getSnapshot().items.find(item => item.file === files[0]).progress, 42);
    assert.equal(q.getSnapshot().activeCount, 2);
    assert.ok(t.calls.every(call => !call.context.signal.aborted));
    t.calls[0].resolve();
    await turn();
    assert.equal(t.calls.length, 2);
    t.calls[1].resolve();
    await turn();
    assert.equal(t.calls[2].file, files[3]);
    t.calls[2].resolve();
    await turn();
    assert.equal(t.calls[3].file, files[2]);
    t.calls[3].resolve();
    await turn();
    assert.deepEqual(statuses(q), ['uploaded', 'uploaded', 'uploaded', 'uploaded']);
  } finally { q.destroy(); }
});

test('disabled queue rejects user commands without cancelling an already active transfer', async () => {
  const files = ['a', 'b'].map(file), t = transport(), changes = [];
  const q = createFileUploadQueue({ files, concurrency: 1, upload: t.upload }, { onChange: next => changes.push(next) });
  try {
    q.uploadAll();
    q.configure({ disabled: true });
    const before = q.getSnapshot(), id = before.items[0].id;
    assert.equal(before.canUpload, false);
    assert.deepEqual(q.add([file('c')]), { accepted: [], rejected: [] });
    q.remove(id); q.cancel(id); q.retry(id); q.uploadAll();
    assert.equal(q.getSnapshot(), before);
    assert.deepEqual(changes, []);
    assert.equal(t.calls[0].context.signal.aborted, false);
    t.calls[0].resolve();
    await turn();
    assert.deepEqual(statuses(q), ['uploaded', 'queued']);
    assert.equal(t.calls.length, 1);
    q.configure({ disabled: false });
    assert.equal(t.calls.length, 2);
    t.calls[1].resolve();
    await turn();
    assert.deepEqual(statuses(q), ['uploaded', 'uploaded']);
  } finally { q.destroy(); }
});

test('rejection observer may replace the authoritative model without stale accepted additions', () => {
  const initial = file('initial'), replacement = file('replacement'), accepted = file('allowed'), rejected = file('blocked');
  const changes = [], rejects = [], t = transport();
  const q = createFileUploadQueue({
    files: [initial], multiple: true, autoUpload: true, upload: t.upload, allow: f => f !== rejected,
  }, {
    onChange: next => changes.push(next),
    onReject(rejections) { rejects.push(rejections); q.setFiles([replacement]); },
  });
  try {
    const result = q.add([accepted, rejected]);
    assertDeepIdentity(result.accepted, [accepted]);
    assertDeepIdentity(result.rejected.map(entry => entry.file), [rejected]);
    assert.equal(rejects.length, 1);
    assertDeepIdentity(q.getSnapshot().items.map(item => item.file), [replacement]);
    assert.deepEqual(changes, []);
    assert.equal(t.calls.length, 0);
  } finally { q.destroy(); }
});

test('progress is clamped, identical reports do not publish, completed progress cannot be replaced', async () => {
  const f = file('one'), t = transport(), observed = [], success = [];
  const q = createFileUploadQueue({ files: [f], upload: t.upload }, { onSuccess: (...args) => success.push(args) });
  const stop = q.subscribe(() => observed.push(q.getSnapshot()));
  try {
    q.uploadAll();
    const report = t.calls[0].context.onProgress;
    report(-5);
    assert.equal(q.getSnapshot().items[0].progress, 0);
    const zero = q.getSnapshot(), count = observed.length;
    report(0); report(NaN); report(Infinity);
    assert.equal(q.getSnapshot(), zero);
    assert.equal(observed.length, count);
    report(37.5);
    assert.equal(q.getSnapshot().items[0].progress, 37.5);
    t.calls[0].resolve('result');
    await turn();
    const completed = q.getSnapshot();
    assert.equal(completed.items[0].progress, 100);
    assertDeepIdentity(success, [[f, 'result']]);
    report(50);
    q.retry(completed.items[0].id); q.cancel(completed.items[0].id); q.uploadAll();
    assert.equal(q.getSnapshot(), completed);
    assert.equal(t.calls.length, 1);
  } finally { stop(); q.destroy(); }
});

test('synchronous transport failure releases capacity and emits the same error before continuing', async () => {
  const files = ['a', 'b'].map(file), failure = new Error('transport failed');
  const errors = [], success = [], calls = [], timeline = [];
  const q = createFileUploadQueue({ files, concurrency: 1, upload(f) {
    calls.push(f); timeline.push(['start', f.name]);
    if (f === files[0]) throw failure;
    return Promise.resolve('ok');
  } }, {
    onError(file,error) {
      errors.push([file,error]);
      timeline.push(['error',file.name,...statuses(q),q.getSnapshot().activeCount]);
    },
    onSuccess(file,result) {
      success.push([file,result]);
      timeline.push(['success',file.name,...statuses(q),q.getSnapshot().activeCount]);
    },
  });
  try {
    q.uploadAll();
    await turn();
    assertDeepIdentity(calls, files);
    assert.deepEqual(statuses(q), ['error', 'uploaded']);
    assertDeepIdentity(errors, [[files[0], failure]]);
    assertDeepIdentity(success, [[files[1], 'ok']]);
    assert.deepEqual(timeline,[
      ['start','a'],['error','a','error','queued',0],
      ['start','b'],['success','b','error','uploaded',0],
    ]);
    assert.equal(q.getSnapshot().activeCount, 0);
    assert.equal(q.getSnapshot().waitingCount, 0);
  } finally { q.destroy(); }
});
