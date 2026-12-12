import assert from 'node:assert/strict';
import { writeHeapSnapshot } from 'node:v8';
import { createFileUploadQueue } from '../../dist/index.js';

const [handle, state, filename, countText] = process.argv.slice(2);
assert.ok(['progress', 'signal', 'promise', 'native-signal'].includes(handle));
assert.ok(['pending', 'cancelled', 'destroyed', 'fulfilled', 'rejected'].includes(state));
const count = Number(countText);
assert.ok(Number.isInteger(count) && count > 0);
class UploadAuditLiveRoot { handles = []; }
class UploadAuditRetainedResource { payload = new Uint8Array(1024); }
class UploadAuditUnrelatedResource {}
const root = globalThis.auditLiveRoot = new UploadAuditLiveRoot();
globalThis.auditUnrelated = new UploadAuditUnrelatedResource();

// The consumer keeps a handle from the real, documented transport boundary.
// The resource is owned by a queue event handler, not by the consumer handle.
async function start(index) {
  const marker = new UploadAuditRetainedResource();
  const file = new File(['payload'], `file-${index}.txt`);
  let resolve, reject, signal, progress, success = 0, failure = 0;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  const queue = createFileUploadQueue({ files: [file], upload(received, context) {
    assert.equal(received, file);
    ({ signal, onProgress: progress } = context);
    root.handles.push(handle === 'promise' ? promise : handle === 'progress' ? progress : signal);
    return promise;
  } }, {
    onSuccess() { success += marker.payload.length; },
    onError() { failure += marker.payload.length; },
  });
  queue.uploadAll();
  const id = queue.getSnapshot().items[0].id;
  progress(37);
  assert.equal(queue.getSnapshot().items[0].progress, 37);
  if (state === 'cancelled') queue.cancel(id);
  else if (state === 'destroyed') queue.destroy();
  else if (state === 'fulfilled') resolve('ok');
  else if (state === 'rejected') reject(new Error('expected transport failure'));
  await new Promise(resolve => setImmediate(resolve));
  if (state === 'cancelled' || state === 'destroyed') {
    assert.equal(signal.aborted, true);
    assert.equal(signal.reason.name, 'AbortError');
  }
  if (state === 'cancelled') assert.equal(queue.getSnapshot().items[0].status, 'cancelled');
  if (state === 'fulfilled') assert.equal(queue.getSnapshot().items[0].status, 'uploaded');
  if (state === 'rejected') assert.equal(queue.getSnapshot().items[0].status, 'error');
  assert.equal(success, state === 'fulfilled' ? marker.payload.length : 0);
  assert.equal(failure, state === 'rejected' ? marker.payload.length : 0);
  if (state !== 'pending') {
    const before = queue.getSnapshot(); progress(90); assert.equal(queue.getSnapshot(), before);
  }
}
// Independent platform control: default abort reasons may retain native V8
// stack frames even with no library and no registered event listener.
function startNativeSignal() {
  const marker = new UploadAuditRetainedResource();
  const controller = new AbortController();
  function abort() {
    assert.equal(marker.payload.length, 1024);
    controller.abort();
  }
  root.handles.push(controller.signal);
  abort();
  assert.equal(controller.signal.reason.name, 'AbortError');
}
for (let index = 0; index < count; index++) {
  if (handle === 'native-signal') startNativeSignal();
  else await start(index);
}
assert.equal(root.handles.length, count);
// Allow completed async work to leave the stack. The assertion is about
// owning paths from retained public handles, not GC timing or total heap size.
for (let i = 0; i < 3; i++) { await new Promise(resolve => setImmediate(resolve)); global.gc(); }
writeHeapSnapshot(filename);
