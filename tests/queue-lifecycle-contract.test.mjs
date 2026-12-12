import test from 'node:test';
import assert from 'node:assert/strict';
import {createFileUploadQueue} from '../dist/index.js';
import {assertDeepIdentity} from './support/identity.mjs';

const file = (name, type = 'text/plain') => new File(['x'], name, {type, lastModified: 1});
const turn = () => new Promise(resolve => setImmediate(resolve));
function transport() {
  const calls = [];
  return {calls, upload(file, context) {
    return new Promise((resolve, reject) => calls.push({file, context, resolve, reject}));
  }};
}
const started = t => t.calls.map(call => call.file);
const model = q => q.getSnapshot().items.map(item => item.file);

test('canUpload publishes transport-only changes and excludes waiting and completed files', async () => {
  const a = file('a'), b = file('b'), t = transport(), seen = [];
  const q = createFileUploadQueue({files: [a, b], concurrency: 1});
  const stop = q.subscribe(() => seen.push(q.getSnapshot().canUpload));
  try {
    assert.deepEqual(q.getSnapshot().rejections, []);
    assert.equal(q.getSnapshot().canUpload, false);
    q.configure({upload: t.upload});
    assert.equal(q.getSnapshot().canUpload, true);
    assert.deepEqual(seen, [true]);
    q.configure({upload: undefined});
    assert.equal(q.getSnapshot().canUpload, false);
    assert.deepEqual(seen, [true, false]);
    q.configure({upload: t.upload});
    q.enqueue([a]);
    assert.equal(q.getSnapshot().canUpload, true);
    q.enqueue([b]);
    assert.equal(q.getSnapshot().canUpload, false);
    assertDeepIdentity(started(t), [a]);
    t.calls[0].resolve('a'); await turn();
    assertDeepIdentity(started(t), [a, b]);
    assert.equal(q.getSnapshot().canUpload, false);
    t.calls[1].resolve('b'); await turn();
    assert.deepEqual(q.getSnapshot().items.map(i => i.status), ['uploaded', 'uploaded']);
    assert.equal(q.getSnapshot().canUpload, false);
  } finally { stop(); q.destroy(); }
});

test('authoritative removal of an active file immediately starts the retained waiting file', async () => {
  const a = file('a'), b = file('b'), c = file('c'), t = transport(), successes = [];
  const q = createFileUploadQueue({files: [a, b, c], concurrency: 1, upload: t.upload}, {onSuccess: (...args) => successes.push(args)});
  try {
    q.enqueue([a, b]);
    const retainedId = q.getSnapshot().items[1].id;
    q.setFiles([b, c]);
    assertDeepIdentity(started(t), [a, b]);
    assert.equal(t.calls[0].context.signal.aborted, true);
    assert.equal(t.calls[1].context.signal.aborted, false);
    assert.equal(q.getSnapshot().items[0].id, retainedId);
    assert.equal(q.getSnapshot().activeCount, 1);
    assert.equal(q.getSnapshot().waitingCount, 0);
    assert.equal(q.getSnapshot().canUpload, true);
    t.calls[0].resolve('stale'); t.calls[1].resolve('fresh'); await turn();
    assertDeepIdentity(successes, [[b, 'fresh']]);
    assert.deepEqual(q.getSnapshot().items.map(i => i.status), ['uploaded', 'queued']);
  } finally { q.destroy(); }
});

test('absent callbacks are not reported as errors and valid selections do not emit rejection events', async () => {
  const a = file('a'), t = transport(), errors = [], rejects = [];
  const q = createFileUploadQueue({upload: t.upload, autoUpload: true}, {onObserverError: error => errors.push(error), onReject: result => rejects.push(result)});
  try {
    q.add([a]);
    assertDeepIdentity(started(t), [a]);
    t.calls[0].resolve('done'); await turn();
    assert.deepEqual(errors, []);
    assert.deepEqual(rejects, []);
    assert.equal(q.getSnapshot().items[0].status, 'uploaded');
  } finally { q.destroy(); }
});

for (const [name, next] of [
  ['accept', {accept: 'image/*'}],
  ['maxFileSize', {maxFileSize: 0}],
  ['allow', {allow: () => false}],
  ['controlled', {controlled: true}],
  ['disabled', {disabled: true}],
]) {
  test(`changing ${name} during validation suppresses stale publication and adoption`, () => {
    const a = file('a'), bad = file('bad', 'image/png'), changes = [], rejects = [], t = transport();
    let changed = false;
    const q = createFileUploadQueue({multiple: true, accept: 'text/plain', autoUpload: true, upload: t.upload, allow() {
      if (!changed) { changed = true; q.configure(next); }
      return true;
    }}, {onChange: files => changes.push(files), onReject: result => rejects.push(result)});
    try {
      const result = q.add([a, bad]);
      assertDeepIdentity(result, {accepted: [a], rejected: [{file: bad, reason: 'type'}]});
      assert.deepEqual(q.getSnapshot().items, []);
      assert.deepEqual(q.getSnapshot().rejections, []);
      assert.deepEqual(changes, []);
      assert.deepEqual(rejects, []);
      assert.deepEqual(t.calls, []);
    } finally { q.destroy(); }
  });
}

test('subscriber replacement during rejection publication wins before the obsolete rejection callback', () => {
  const a = file('a'), bad = file('bad', 'image/png'), replacement = file('replacement'), changes = [], rejects = [], t = transport();
  const q = createFileUploadQueue({multiple: true, accept: 'text/plain', autoUpload: true, upload: t.upload}, {onChange: files => changes.push(files), onReject: result => rejects.push(result)});
  let replaced = false;
  const stop = q.subscribe(() => {
    if (!replaced && q.getSnapshot().rejections.length) { replaced = true; q.setFiles([replacement]); }
  });
  try {
    assertDeepIdentity(q.add([a, bad]), {accepted: [a], rejected: [{file: bad, reason: 'type'}]});
    assert.equal(replaced, true);
    assertDeepIdentity(model(q), [replacement]);
    assert.deepEqual(changes, []);
    assert.deepEqual(rejects, []);
    assert.deepEqual(t.calls, []);
  } finally { stop(); q.destroy(); }
});

test('a newer authoritative model in onChange suppresses the obsolete automatic upload', () => {
  const a = file('a'), replacement = file('replacement'), changes = [], t = transport();
  const q = createFileUploadQueue({multiple: true, autoUpload: true, upload: t.upload}, {onChange(files) {
    changes.push(files); q.setFiles([replacement, a]);
  }});
  try {
    assertDeepIdentity(q.add([a]).accepted, [a]);
    assertDeepIdentity(changes, [[a]]);
    assertDeepIdentity(model(q), [replacement, a]);
    assert.deepEqual(t.calls, []);
    assert.equal(q.getSnapshot().canUpload, true);
    assert.equal(q.getSnapshot().waitingCount, 0);
  } finally { q.destroy(); }
});

test('removing an unknown id in controlled mode does not propose a model', () => {
  const a = file('a'), changes = [];
  const q = createFileUploadQueue({files: [a], controlled: true}, {onChange: files => changes.push(files)});
  try {
    const before = q.getSnapshot();
    q.remove('unknown-file-id');
    assert.equal(q.getSnapshot(), before);
    assert.deepEqual(changes, []);
  } finally { q.destroy(); }
});

test('controlled removal during validation supersedes the older addition proposal', () => {
  const a = file('a'), b = file('b'), changes = [];
  const q = createFileUploadQueue({files: [a], controlled: true, multiple: true, allow() {
    q.remove(q.getSnapshot().items[0].id); return true;
  }}, {onChange: files => changes.push(files)});
  try {
    assertDeepIdentity(q.add([b]).accepted, [b]);
    assertDeepIdentity(model(q), [a]);
    assert.deepEqual(changes, [[]]);
  } finally { q.destroy(); }
});

test('retry of a cancelled item requires enabled scheduling and an available transport', () => {
  const a = file('a'), t = transport();
  const q = createFileUploadQueue({files: [a], upload: t.upload});
  try {
    q.uploadAll(); const id = q.getSnapshot().items[0].id;
    q.cancel(id);
    assert.equal(q.getSnapshot().items[0].status, 'cancelled');
    assert.equal(q.getSnapshot().canUpload, false);
    q.configure({disabled: true});
    const disabled = q.getSnapshot(); q.retry(id);
    assert.equal(q.getSnapshot(), disabled);
    q.configure({disabled: false, upload: undefined});
    const noTransport = q.getSnapshot(); q.retry(id);
    assert.equal(q.getSnapshot(), noTransport);
    assert.equal(q.getSnapshot().waitingCount, 0);
    assertDeepIdentity(started(t), [a]);
    q.configure({upload: t.upload}); q.retry(id);
    assertDeepIdentity(started(t), [a, a]);
    assert.equal(q.getSnapshot().items[0].status, 'uploading');
  } finally { q.destroy(); }
});

test('enqueue during an uploading notification preserves scheduler start order and capacity', async () => {
  const a = file('a'), b = file('b'), c = file('c'), t = transport();
  const q = createFileUploadQueue({files: [a, b, c], upload: t.upload, concurrency: 2});
  let enqueued = false;
  const stop = q.subscribe(() => {
    if (!enqueued && q.getSnapshot().items[0].status === 'uploading') { enqueued = true; q.enqueue([c]); }
  });
  try {
    q.enqueue([a, b]);
    assert.equal(enqueued, true);
    assertDeepIdentity(started(t), [a, b]);
    assert.equal(q.getSnapshot().activeCount, 2);
    assert.equal(q.getSnapshot().waitingCount, 1);
    t.calls[0].resolve(); await turn();
    assertDeepIdentity(started(t), [a, b, c]);
    assert.equal(q.getSnapshot().activeCount, 2);
    assert.equal(q.getSnapshot().waitingCount, 0);
  } finally { stop(); q.destroy(); }
});

test('completion removed by a synchronous subscriber does not emit a stale success', async () => {
  const a = file('a'), b = file('b'), t = transport(), successes = [];
  const q = createFileUploadQueue({files: [a, b], upload: t.upload, concurrency: 2}, {onSuccess: (...args) => successes.push(args)});
  const stop = q.subscribe(() => {
    const item = q.getSnapshot().items.find(item => item.file === a);
    if (item?.status === 'uploaded') q.remove(item.id);
  });
  try {
    q.uploadAll();
    t.calls[1].resolve('b'); await turn();
    t.calls[0].resolve('a'); await turn();
    assertDeepIdentity(successes, [[b, 'b']]);
    assertDeepIdentity(model(q), [b]);
    assert.equal(q.getSnapshot().items[0].status, 'uploaded');
    assert.equal(q.getSnapshot().activeCount, 0);
  } finally { stop(); q.destroy(); }
});

test('destroy during terminal state notification prevents a stale success callback', async () => {
  const a = file('a'), t = transport(), successes = [];
  const q = createFileUploadQueue({files: [a], upload: t.upload}, {onSuccess: (...args) => successes.push(args)});
  const stop = q.subscribe(() => { if (q.getSnapshot().items[0].status === 'uploaded') q.destroy(); });
  try {
    q.uploadAll(); t.calls[0].resolve('done'); await turn();
    assert.deepEqual(successes, []);
    assert.equal(q.getSnapshot().items[0].status, 'uploaded');
    assert.equal(q.getSnapshot().activeCount, 0);
  } finally { stop(); q.destroy(); }
});

test('retry from the error state notification supersedes the older error callback', async () => {
  const a = file('a'), t = transport(), errors = [], successes = [];
  const q = createFileUploadQueue({files: [a], upload: t.upload}, {onError: (...args) => errors.push(args), onSuccess: (...args) => successes.push(args)});
  let retried = false;
  const stop = q.subscribe(() => {
    const item = q.getSnapshot().items[0];
    if (!retried && item.status === 'error') { retried = true; q.retry(item.id); }
  });
  try {
    q.uploadAll(); t.calls[0].reject(new Error('old attempt')); await turn();
    assert.equal(retried, true);
    assertDeepIdentity(started(t), [a, a]);
    assert.deepEqual(errors, []);
    assert.equal(q.getSnapshot().items[0].status, 'uploading');
    t.calls[1].resolve('new attempt'); await turn();
    assertDeepIdentity(successes, [[a, 'new attempt']]);
    assert.equal(q.getSnapshot().items[0].status, 'uploaded');
  } finally { stop(); q.destroy(); }
});

test('explicit undefined files in configuration clears the adopted selection and retires its transfer', () => {
  const a = file('a'), t = transport();
  const q = createFileUploadQueue({files: [a], upload: t.upload});
  try {
    q.uploadAll(); q.configure({files: undefined});
    assert.deepEqual(model(q), []);
    assert.equal(q.getSnapshot().activeCount, 0);
    assert.equal(q.getSnapshot().waitingCount, 0);
    assert.equal(q.getSnapshot().canUpload, false);
    assert.equal(t.calls[0].context.signal.aborted, true);
  } finally { q.destroy(); }
});

test('destroyed queue ignores later commands and stale transport results', async () => {
  const a = file('a'), b = file('b'), c = file('c'), t = transport(), events = [], seen = [];
  const q = createFileUploadQueue({files: [a, b], concurrency: 1, upload: t.upload}, {onChange: (...args) => events.push(args), onReject: (...args) => events.push(args), onSuccess: (...args) => events.push(args), onError: (...args) => events.push(args), onObserverError: (...args) => events.push(args)});
  const stop = q.subscribe(() => seen.push(q.getSnapshot()));
  try {
    q.uploadAll(); const [first, second] = q.getSnapshot().items;
    q.destroy(); const last = q.getSnapshot(), count = seen.length;
    assert.equal(t.calls[0].context.signal.aborted, true);
    q.configure({files: [c], upload: t.upload}); q.setFiles([c]);
    assert.deepEqual(q.add([c]), {accepted: [], rejected: []});
    q.remove(first.id); q.enqueue([b, c]); q.uploadAll(); q.cancel(second.id); q.retry(first.id);
    q.destroy(); t.calls[0].context.onProgress(90); t.calls[0].resolve('stale'); await turn();
    assert.equal(q.getSnapshot(), last);
    assert.equal(seen.length, count);
    assert.deepEqual(events, []);
    assertDeepIdentity(started(t), [a]);
  } finally { stop(); q.destroy(); }
});

test('new additions never collide with ids of initially adopted files', () => {
  const a = file('a'), b = file('b'), c = file('c');
  const q = createFileUploadQueue({files: [a, b], multiple: true});
  try {
    const ids = q.getSnapshot().items.map(i => i.id);
    q.add([c]);
    const current = q.getSnapshot().items;
    assert.deepEqual(current.slice(0, 2).map(i => i.id), ids);
    assert.equal(new Set(current.map(i => i.id)).size, 3);
    q.remove(current[2].id);
    assertDeepIdentity(model(q), [a, b]);
    assert.deepEqual(q.getSnapshot().items.map(i => i.id), ids);
  } finally { q.destroy(); }
});

test('consecutive policy and model updates during validation do not revive the stale addition', () => {
  const a = file('a'), replacement = file('replacement'), changes = [], t = transport();
  const q = createFileUploadQueue({multiple: true, upload: t.upload, autoUpload: true, allow() {
    q.configure({maxFiles: 2}); q.setFiles([replacement]); return true;
  }}, {onChange: files => changes.push(files)});
  try {
    assertDeepIdentity(q.add([a]).accepted, [a]);
    assertDeepIdentity(model(q), [replacement]);
    assert.deepEqual(changes, []);
    assert.deepEqual(t.calls, []);
  } finally { q.destroy(); }
});

test('a policy update and nested rejected addition preserve the newest validation result', () => {
  const a = file('a'), bad = file('bad', 'image/png'), changes = [], rejections = [];
  const q = createFileUploadQueue({multiple: true, accept: 'text/plain', allow() {
    q.configure({maxFiles: 2}); q.add([bad]); return true;
  }}, {onChange: files => changes.push(files), onReject: rejected => rejections.push(rejected)});
  try {
    assertDeepIdentity(q.add([a]), {accepted: [a], rejected: []});
    assert.deepEqual(model(q), []);
    assertDeepIdentity(q.getSnapshot().rejections, [{file: bad, reason: 'type'}]);
    assertDeepIdentity(rejections, [[{file: bad, reason: 'type'}]]);
    assert.deepEqual(changes, []);
  } finally { q.destroy(); }
});

test('controlled removal followed by a policy update never revives an older addition proposal', () => {
  const a = file('a'), b = file('b'), changes = [];
  const q = createFileUploadQueue({files: [a], controlled: true, multiple: true, allow() {
    q.remove(q.getSnapshot().items[0].id); q.configure({maxFiles: 2}); return true;
  }}, {onChange: files => changes.push(files)});
  try {
    assertDeepIdentity(q.add([b]).accepted, [b]);
    assertDeepIdentity(model(q), [a]);
    assert.deepEqual(changes, [[]]);
  } finally { q.destroy(); }
});

test('disabled enqueue does not retain a deferred command after enabling', () => {
  const a = file('a'), t = transport();
  const q = createFileUploadQueue({files: [a], upload: t.upload, disabled: true});
  try {
    const disabled = q.getSnapshot();
    q.enqueue([a]);
    assert.equal(q.getSnapshot(), disabled);
    q.configure({disabled: false});
    assert.equal(q.getSnapshot().waitingCount, 0);
    assert.equal(q.getSnapshot().canUpload, true);
    assert.deepEqual(t.calls, []);
    q.enqueue([a]);
    assertDeepIdentity(started(t), [a]);
  } finally { q.destroy(); }
});

for (const concurrency of [NaN, Infinity, -Infinity]) {
  test(`non-finite concurrency ${String(concurrency)} preserves the two-slot fallback`, () => {
    const a = file('a'), b = file('b'), c = file('c'), t = transport();
    const q = createFileUploadQueue({files: [a, b, c], concurrency, upload: t.upload});
    try {
      q.uploadAll();
      assertDeepIdentity(started(t), [a, b]);
      assert.equal(q.getSnapshot().activeCount, 2);
      assert.equal(q.getSnapshot().waitingCount, 1);
    } finally { q.destroy(); }
  });
}

test('progress from a cancelled transfer during its notification cannot modify the cancelled snapshot', () => {
  const a = file('a'), t = transport(), snapshots = [];
  const q = createFileUploadQueue({files: [a], upload: t.upload});
  let reported = false;
  const stop = q.subscribe(() => {
    const state = q.getSnapshot(); snapshots.push(state);
    if (!reported && state.items[0].status === 'cancelled') {
      reported = true; t.calls[0].context.onProgress(70);
    }
  });
  try {
    q.uploadAll();
    q.cancel(q.getSnapshot().items[0].id);
    assert.equal(reported, true);
    assert.equal(q.getSnapshot().items[0].status, 'cancelled');
    assert.equal(q.getSnapshot().items[0].progress, null);
    assert.equal(q.getSnapshot().activeCount, 0);
    assert.equal(snapshots.filter(s => s.items[0].status === 'cancelled').length, 1);
  } finally { stop(); q.destroy(); }
});

test('destroy during atomic file configuration never publishes another snapshot or observer error', () => {
  const a = file('a'), b = file('b'), t = transport(), errors = [];
  const q = createFileUploadQueue({files: [a], upload: t.upload}, {onObserverError: error => errors.push(error)});
  let terminal;
  const stop = q.subscribe(() => {
    if (q.getSnapshot().items.length === 2) { terminal = q.getSnapshot(); q.destroy(); }
  });
  try {
    q.uploadAll(); q.configure({files: [a, b]});
    assert.ok(terminal);
    assert.equal(q.getSnapshot(), terminal);
    assert.equal(t.calls[0].context.signal.aborted, true);
    assert.deepEqual(errors, []);
  } finally { stop(); q.destroy(); }
});

test('destroy releases the readable-store subscription lifecycle while preserving its last snapshot', () => {
  const q = createFileUploadQueue({files: [file('a')]});
  const before = q.getSnapshot();
  const stop = q.subscribe(() => assert.fail('Unexpected notification during destruction'));
  try {
    q.destroy();
    assert.equal(q.getSnapshot(), before);
    assert.throws(() => q.subscribe(() => {}), /destroyed/i);
  } finally { stop(); q.destroy(); }
});

test('cancellation wins over a settled transport whose completion has not been published', async () => {
  const a = file('a'), t = transport(), successes = [];
  const q = createFileUploadQueue({files: [a], upload: t.upload}, {onSuccess: (...args) => successes.push(args)});
  try {
    q.uploadAll(); const id = q.getSnapshot().items[0].id;
    t.calls[0].resolve('retired'); q.cancel(id); q.retry(id);
    assertDeepIdentity(started(t), [a, a]);
    const retry = q.getSnapshot(); await turn();
    assert.equal(q.getSnapshot(), retry);
    assert.deepEqual(successes, []);
    assert.equal(retry.items[0].status, 'uploading');
    assert.equal(retry.activeCount, 1);
    t.calls[1].resolve('current'); await turn();
    assertDeepIdentity(successes, [[a, 'current']]);
    assert.equal(q.getSnapshot().items[0].status, 'uploaded');
  } finally { q.destroy(); }
});
