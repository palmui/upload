import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const probe = fileURLToPath(new URL('./probe.mjs', import.meta.url));
// V8-specific ownership path diagnostic, adapted from Palm UI Core's lifetime
// audit. Include lexical parent contexts (V8 may retain a captured local frame
// even after its callback cell is cleared); exclude module/global contexts,
// prototypes, metadata and weak edges. Positive controls must prove reachability.
function ownershipPaths(snapshot, includeNativeStack = false) {
  const { nodes, edges, strings } = snapshot;
  const meta = snapshot.snapshot.meta;
  const nf = meta.node_fields.length, ef = meta.edge_fields.length;
  const field = (fields, name) => {
    const index = fields.indexOf(name);
    assert.notEqual(index, -1, `unsupported V8 heap snapshot schema: ${name}`);
    return index;
  };
  const nt = field(meta.node_fields, 'type'), nn = field(meta.node_fields, 'name');
  const ne = field(meta.node_fields, 'edge_count');
  const et = field(meta.edge_fields, 'type'), en = field(meta.edge_fields, 'name_or_index');
  const to = field(meta.edge_fields, 'to_node');
  const nodeType = i => meta.node_types[nt][nodes[i + nt]];
  const nodeName = i => strings[nodes[i + nn]];
  const edgeType = i => meta.edge_types[et][edges[i + et]];
  const edgeName = i => ['element', 'hidden'].includes(edgeType(i)) ? String(edges[i + en]) : strings[edges[i + en]];
  const offsets = [], roots = [], markers = [], unrelated = [];
  let offset = 0;
  for (let i = 0; i < nodes.length; i += nf) {
    offsets.push(offset); offset += nodes[i + ne] * ef;
    if (nodeType(i) !== 'object') continue;
    if (nodeName(i) === 'UploadAuditLiveRoot') roots.push(i);
    if (nodeName(i) === 'UploadAuditRetainedResource') markers.push(i);
    if (nodeName(i) === 'UploadAuditUnrelatedResource') unrelated.push(i);
  }
  assert.equal(offset, edges.length);
  assert.equal(roots.length, 1, 'unique live handle root');
  assert.equal(unrelated.length, 1, 'unique unrelated live marker');
  function localContext(target) {
    if (nodeName(target) !== 'system / Context') return false;
    const start = offsets[target / nf];
    for (let i = start; i < start + nodes[target + ne] * ef; i += ef) {
      if (edgeType(i) === 'internal' && edgeName(i) === 'extension' && nodeName(edges[i + to]) === 'system / SourceTextModule') return false;
    }
    return true;
  }
  // The fixture uses only native default AbortError reasons. Preserve their
  // actual stack paths as a separate observation; they are not queue-owned
  // event listeners. Restrict the exception to the reason's unnamed private
  // stack array, not arbitrary Error properties, signals or callback edges.
  const nativeReasons = new Set();
  for (let source = 0; source < nodes.length; source += nf) {
    if (nodeType(source) !== 'object' || nodeName(source) !== 'AbortSignal') continue;
    const start = offsets[source / nf];
    for (let i = start; i < start + nodes[source + ne] * ef; i += ef) {
      if (edgeType(i) === 'property' && edgeName(i) === '<symbol kReason>' && nodeType(edges[i + to]) === 'object' && nodeName(edges[i + to]) === 'Error') nativeReasons.add(edges[i + to]);
    }
  }
  const allowed = (kind, name, source, target) => {
    if (!includeNativeStack && nativeReasons.has(source) && kind === 'property' && name === '<symbol>' && nodeType(target) === 'array') return false;
    if (kind === 'property') return name !== '__proto__';
    if (kind === 'context' || kind === 'element') return true;
    const type = nodeType(source), context = nodeName(source) === 'system / Context';
    // A retained pending transport owns its Promise reactions and suspended
    // async continuation. Traverse only these specific V8 runtime objects.
    if (kind === 'hidden') return context || type === 'array' || nodeName(source) === 'system / PromiseReaction';
    if (kind !== 'internal') return false;
    if (name === 'previous') return context && localContext(target);
    if (nodeName(source) === 'Promise' && name === 'reactions_or_result') return nodeName(target) === 'system / PromiseReaction';
    if (context && name === 'extension' && nodeName(target) === 'Generator') return true;
    if (nodeName(source) === 'Generator' && (name === 'context' || name === 'parameters_and_registers')) return true;
    return (type === 'closure' && name === 'context' && localContext(target)) ||
      ['table', 'properties', 'elements'].includes(name) ||
      (type === 'array' && /^\d+$/.test(name));
  };
  const queue = [...roots], visited = new Map([[roots[0], null]]);
  for (let k = 0; k < queue.length; k++) {
    const source = queue[k], start = offsets[source / nf];
    for (let i = start; i < start + nodes[source + ne] * ef; i += ef) {
      const kind = edgeType(i), name = edgeName(i), target = edges[i + to];
      if (!visited.has(target) && allowed(kind, name, source, target)) {
        visited.set(target, { source, kind, name }); queue.push(target);
      }
    }
  }
  assert.ok(!visited.has(unrelated[0]), 'unrelated global object is not owned by the public handle');
  const retained = markers.filter(marker => visited.has(marker));
  const path = [];
  for (let i = retained[0]; i !== undefined && visited.get(i);) {
    const { source, kind, name } = visited.get(i);
    path.unshift(`${nodeType(source)}:${nodeName(source)} --${kind}:${name}--> ${nodeType(i)}:${nodeName(i)}`);
    i = source;
  }
  return { retained: retained.length, totalMarkers: markers.length, path };
}

function capture(directory, handle, state, count) {
  const filename = join(directory, `${handle}-${state}-${count}.heapsnapshot`);
  const child = spawnSync(process.execPath, ['--expose-gc', probe, handle, state, filename, String(count)], { encoding: 'utf8', timeout: 60000 });
  assert.ifError(child.error);
  assert.equal(child.status, 0, child.stderr);
  const snapshot = JSON.parse(readFileSync(filename, 'utf8'));
  return { ...ownershipPaths(snapshot), includingNativeStack: ownershipPaths(snapshot, true) };
}

for (const handle of ['progress', 'signal', 'promise']) test(`${handle}: retired transfers have no queue resource owning path in V8`, () => {
  const directory = mkdtempSync(join(tmpdir(), 'palm-upload-lifetime-'));
  try {
    const count = 16;
    if (handle === 'signal') {
      const native = capture(directory, 'native-signal', 'cancelled', count);
      console.log(JSON.stringify({ node: process.version, v8: process.versions.v8, nativeAbortControl: native }));
      assert.equal(native.retained, 0, 'default native abort reason has no application-owned listener path');
    }
    const pending = capture(directory, handle, 'pending', count);
    assert.equal(pending.retained, count, 'positive ownership control');
    for (const state of ['cancelled', 'destroyed', 'fulfilled', 'rejected']) {
      const retired = capture(directory, handle, state, count);
      console.log(JSON.stringify({ node: process.version, v8: process.versions.v8, handle, state, count, pending, retired }));
      assert.equal(retired.retained, 0, `owning path after ${state}: ${retired.path.join(' / ')}`);
    }
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
