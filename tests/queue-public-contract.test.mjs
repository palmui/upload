import test from 'node:test';
import assert from 'node:assert/strict';
import {assertDeepIdentity} from './support/identity.mjs';
import {createFileUploadQueue, validateFiles, fileLimit, fileLabel, createFileSizeFormatter} from '../dist/index.js';

const file = (name, type = 'text/plain', lastModified = 1) => new File(['x'], name, {type, lastModified});
const turn = () => new Promise(resolve => setImmediate(resolve));
function transport() {
  const calls = [];
  const upload = (file, context) => new Promise((resolve, reject) => calls.push({file, context, resolve, reject}));
  return {calls, upload};
}
const statuses = queue => queue.getSnapshot().items.map(item => item.status);

test('changing transport and increasing concurrency schedules waiting files without replacing active transfers', async () => {
  const files = ['a', 'b', 'c'].map(name => file(name));
  const old = transport(), next = transport(), events = [];
  const queue = createFileUploadQueue({files, concurrency: 1, upload: old.upload}, {onSuccess: (file, result) => events.push([file.name, result])});
  try {
    queue.uploadAll();
    assertDeepIdentity(old.calls.map(call => call.file), [files[0]]);
    queue.configure({upload: next.upload, concurrency: 2});
    assertDeepIdentity(next.calls.map(call => call.file), [files[1]]);
    assert.equal(old.calls[0].context.signal.aborted, false);
    assert.deepEqual(statuses(queue), ['uploading', 'uploading', 'queued']);
    assert.equal(queue.getSnapshot().activeCount, 2);
    assert.equal(queue.getSnapshot().waitingCount, 1);
    old.calls[0].resolve('old result');
    await turn();
    assertDeepIdentity(next.calls.map(call => call.file), files.slice(1));
    next.calls[0].resolve('new b'); await turn();
    next.calls[1].resolve('new c'); await turn();
    assert.deepEqual(events, [['a', 'old result'], ['b', 'new b'], ['c', 'new c']]);
    assert.deepEqual(statuses(queue), ['uploaded', 'uploaded', 'uploaded']);
    assert.equal(queue.getSnapshot().activeCount, 0);
    assert.equal(queue.getSnapshot().waitingCount, 0);
  } finally { queue.destroy(); }
});

test('explicitly enqueued files wait for an available transport', async () => {
  const a = file('a'), b = file('b'), t = transport();
  const queue = createFileUploadQueue({files: [a, b], concurrency: 1});
  try {
    queue.uploadAll();
    assert.equal(queue.getSnapshot().waitingCount, 0);
    queue.enqueue([b]);
    assert.equal(queue.getSnapshot().waitingCount, 1);
    assert.equal(queue.getSnapshot().canUpload, false);
    queue.configure({upload: t.upload});
    assertDeepIdentity(t.calls.map(call => call.file), [b]);
    assert.equal(queue.getSnapshot().canUpload, true);
    t.calls[0].resolve('done'); await turn();
    assert.deepEqual(statuses(queue), ['queued', 'uploaded']);
    assert.equal(queue.getSnapshot().waitingCount, 0);
  } finally { queue.destroy(); }
});

test('initial and externally adopted files are not automatically uploaded', () => {
  const a = file('a'), b = file('b'), c = file('c'), t = transport(), changes = [];
  const queue = createFileUploadQueue({files: [a], multiple: true, autoUpload: true, upload: t.upload}, {onChange: files => changes.push(files)});
  try {
    assert.deepEqual(t.calls, []);
    queue.setFiles([b]);
    assert.deepEqual(t.calls, []);
    assert.deepEqual(changes, []);
    queue.add([c]);
    assertDeepIdentity(t.calls.map(call => call.file), [c]);
    assertDeepIdentity(changes, [[b, c]]);
    assert.deepEqual(statuses(queue), ['queued', 'uploading']);
    queue.configure({files: []});
    assert.equal(t.calls[0].context.signal.aborted, true);
    assert.deepEqual(queue.getSnapshot().items, []);
    assert.equal(queue.getSnapshot().activeCount, 0);
    assert.equal(queue.getSnapshot().waitingCount, 0);
  } finally { queue.destroy(); }
});

test('a removed uploading item never reaches the transport if removal occurs in its notification', () => {
  const a = file('a'), b = file('b'), t = transport();
  const queue = createFileUploadQueue({files: [a, b], multiple: true, concurrency: 1, upload: t.upload});
  const stop = queue.subscribe(() => {
    const item = queue.getSnapshot().items.find(item => item.file === a);
    if (item?.status === 'uploading') queue.remove(item.id);
  });
  try {
    queue.uploadAll();
    assertDeepIdentity(t.calls.map(call => call.file), [b]);
    assertDeepIdentity(queue.getSnapshot().items.map(item => item.file), [b]);
    assert.deepEqual(statuses(queue), ['uploading']);
    assert.equal(queue.getSnapshot().activeCount, 1);
    assert.equal(queue.getSnapshot().waitingCount, 0);
  } finally { stop(); queue.destroy(); }
});

test('throwing selection observers and error observer cannot prevent accepted uploads', async () => {
  const a = file('a'), bad = file('bad', 'image/png'), t = transport();
  const rejectionError = new Error('reject observer'), changeError = new Error('change observer'), errors = [], successes = [];
  const queue = createFileUploadQueue({multiple: true, accept: 'text/plain', autoUpload: true, upload: t.upload}, {
    onReject() { throw rejectionError; }, onChange() { throw changeError; },
    onObserverError(error) { errors.push(error); throw new Error('observer of observer'); },
    onSuccess: (file, result) => successes.push([file, result]),
  });
  try {
    const result = queue.add([bad, a]);
    assertDeepIdentity(result, {accepted: [a], rejected: [{file: bad, reason: 'type'}]});
    assertDeepIdentity(errors, [rejectionError, changeError]);
    assertDeepIdentity(t.calls.map(call => call.file), [a]);
    t.calls[0].resolve('ok'); await turn();
    assertDeepIdentity(successes, [[a, 'ok']]);
    assert.deepEqual(statuses(queue), ['uploaded']);
  } finally { queue.destroy(); }
});

test('published snapshots and rejection entries are immutable and old snapshots retain their values', () => {
  const a = file('a'), bad = file('bad', 'image/png'), t = transport();
  const queue = createFileUploadQueue({multiple: true, accept: 'text/plain', upload: t.upload});
  try {
    queue.add([a, bad]);
    const first = queue.getSnapshot();
    assert.ok(Object.isFrozen(first));
    assert.ok(Object.isFrozen(first.items));
    assert.ok(Object.isFrozen(first.items[0]));
    assert.ok(Object.isFrozen(first.rejections));
    assert.ok(Object.isFrozen(first.rejections[0]));
    queue.uploadAll();
    t.calls[0].context.onProgress(42);
    assert.equal(first.items[0].status, 'queued');
    assert.equal(first.items[0].progress, null);
    assertDeepIdentity(first.rejections, [{file: bad, reason: 'type'}]);
    assert.equal(queue.getSnapshot().items[0].progress, 42);
  } finally { queue.destroy(); }
});

test('validation rejects duplicate metadata inside a new batch and preserves rejection identities', () => {
  const a = file('a.txt'), duplicate = file('a.txt'), other = file('a.txt', 'text/plain', 2);
  const result = validateFiles([a, duplicate, other], [], {multiple: true});
  assert.equal(result.accepted.length, 2);
  assert.equal(result.accepted[0], a);
  assert.equal(result.accepted[1], other);
  assert.equal(result.rejected.length, 1);
  assert.equal(result.rejected[0].file, duplicate);
  assert.equal(result.rejected[0].reason, 'duplicate');
});

test('multiple file limits leave unrestricted selection unbounded and finite zero rejects additions', () => {
  const a = file('a'), b = file('b');
  assert.equal(fileLimit({multiple: true}), Infinity);
  assert.equal(fileLimit({multiple: true, maxFiles: 0}), 0);
  assertDeepIdentity(validateFiles([a, b], [], {multiple: true, maxFiles: 0}), {accepted: [], rejected: [{file: a, reason: 'limit'}, {file: b, reason: 'limit'}]});
  assertDeepIdentity(validateFiles([a, b], [], {multiple: true}), {accepted: [a, b], rejected: []});
});

test('fileLabel inserts the literal file name without interpreting replacement tokens', () => {
  const a = file("a$&$`$'$$.txt");
  assert.equal(fileLabel('Remove {name} now', a), "Remove a$&$`$'$$.txt now");
  assert.equal(fileLabel('Remove file', a), 'Remove file');
});

test('file size formatting preserves fractional gigabytes with the binary divisor', () => {
  const format = createFileSizeFormatter('en-US');
  assert.equal(format(1610612736).replace(/\s+/gu, ' '), '1.5 GB');
});
