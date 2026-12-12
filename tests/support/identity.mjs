import assert from 'node:assert/strict';

// Node deep equality does not prove that the original File or Error was delivered.
// Keep the full structural assertion, then check reference-bearing fixture leaves.
export function assertDeepIdentity(actual, expected) {
  assert.deepEqual(actual, expected);
  function visit(value, reference, path) {
    if (reference instanceof File || reference instanceof Error) {
      assert.strictEqual(value, reference, path);
    } else if (Array.isArray(reference) || (reference && Object.getPrototypeOf(reference) === Object.prototype)) {
      for (const key of Object.keys(reference)) visit(value[key], reference[key], path + '.' + key);
    }
  }
  visit(actual, expected, 'result');
}
