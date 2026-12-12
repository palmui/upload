import test from 'node:test';
import assert from 'node:assert/strict';
import {assertDeepIdentity} from './support/identity.mjs';

test('reference-aware assertions reject substituted files and errors inside otherwise equal results', () => {
  const first = new File(['a'], 'first.txt', {lastModified: 1});
  const other = new File(['b'], 'other.txt', {lastModified: 2});
  const failure = new Error('upload failed');
  const expected = {accepted: [first], errors: [[first, failure]]};
  assert.doesNotThrow(() => assertDeepIdentity({accepted: [first], errors: [[first, failure]]}, expected));
  assert.throws(() => assertDeepIdentity({accepted: [other], errors: [[first, failure]]}, expected), {name: 'AssertionError'});
  assert.throws(() => assertDeepIdentity({accepted: [first], errors: [[first, new Error('upload failed')]]}, expected), {name: 'AssertionError'});
  assert.throws(() => assertDeepIdentity({accepted: [first], errors: []}, expected), {name: 'AssertionError'});
});
