import test from 'node:test';
import assert from 'node:assert/strict';
import {fileLimit, validateFiles, isImage, imageAccept, fileUploadLabels, fileLabel} from '../dist/index.js';
import {assertDeepIdentity} from './support/identity.mjs';

const file = (name, type = '', contents = 'x') => new File([contents], name, {type, lastModified: 1});
// Each supported image format is independently exercised with no MIME metadata.
const formats = ['PNG', 'JPG', 'JPEG', 'GIF', 'WEBP', 'AVIF', 'SVG', 'BMP', 'ICO', 'TIFF', 'HEIC', 'HEIF'];
for (const format of formats) {
  test(`image selection accepts ${format} by extension without a MIME type`, () => {
    const image = file(`photo.${format}`);
    assert.equal(isImage(image), true);
    assertDeepIdentity(validateFiles([image], [], {accept: imageAccept}), {accepted: [image], rejected: []});
  });
}

test('image accept tokens describe supported formats and do not accept unrelated files', () => {
  const tokens = imageAccept.split(',');
  assert.ok(tokens.includes('image/*'));
  assert.equal(new Set(tokens).size, tokens.length);
  assert.ok(tokens.every(token => token === 'image/*' || /^\.[a-z0-9]+$/u.test(token)));
  for (const format of formats) assert.ok(tokens.includes('.' + format.toLowerCase()), format);
  const unknown = file('notes.txt'), fake = file('photo.png', 'text/plain'), image = file('photo.bin', 'image/png');
  assert.equal(isImage(unknown), false);
  assert.equal(isImage(fake), false);
  assert.equal(isImage(image), true);
  assertDeepIdentity(validateFiles([unknown, image], [], {multiple: true, accept: imageAccept}), {accepted: [image], rejected: [{file: unknown, reason: 'type'}]});
});

test('accept tokens ignore whitespace and empty entries without weakening exact MIME matches', () => {
  const text = file('note.dat', 'text/plain;charset=utf-8'), jpeg = file('photo.JPG'), other = file('sound.bin', 'audio/mpeg');
  const result = validateFiles([text, jpeg, other], [], {multiple: true, accept: '  TEXT/PLAIN , , .JPG  , '});
  assertDeepIdentity(result, {accepted: [text, jpeg], rejected: [{file: other, reason: 'type'}]});
  assertDeepIdentity(validateFiles([text, other], [], {multiple: true, accept: ' , , '}), {accepted: [text, other], rejected: []});
});

test('MIME wildcards accept the media family, not a merely similar prefix', () => {
  const plain = file('plain.dat', 'text/plain'), csv = file('table.dat', 'text/csv'), near = file('near.dat', 'textual/plain');
  assertDeepIdentity(validateFiles([plain, csv, near], [], {multiple: true, accept: 'text/*'}), {accepted: [plain, csv], rejected: [{file: near, reason: 'type'}]});
  const similar = file('similar.dat', 'text/plainx');
  assertDeepIdentity(validateFiles([plain, csv, similar], [], {multiple: true, accept: 'text/plain'}), {accepted: [plain], rejected: [{file: csv, reason: 'type'}, {file: similar, reason: 'type'}]});
});

test('finite fractional file counts admit only complete files', () => {
  const a = file('a'), b = file('b'), c = file('c');
  assert.equal(fileLimit({multiple: true, maxFiles: 2.9}), 2);
  assertDeepIdentity(validateFiles([a, b, c], [], {multiple: true, maxFiles: 2.9}), {accepted: [a, b], rejected: [{file: c, reason: 'limit'}]});
});

for (const limit of [Infinity, -Infinity, NaN]) {
  test(`non-finite count limit ${String(limit)} retains the existing unlimited selection behavior`, () => {
    const a = file('a'), b = file('b');
    assert.equal(fileLimit({multiple: true, maxFiles: limit}), Infinity);
    assertDeepIdentity(validateFiles([a, b], [], {multiple: true, maxFiles: limit}), {accepted: [a, b], rejected: []});
  });
  test(`non-finite byte limit ${String(limit)} retains the existing unlimited size behavior`, () => {
    const a = file('a', '', 'payload');
    assertDeepIdentity(validateFiles([a], [], {maxFileSize: limit}), {accepted: [a], rejected: []});
  });
}

test('negative byte limit clamps to zero, allowing empty files only', () => {
  const empty = file('empty', '', ''), full = file('full');
  assertDeepIdentity(validateFiles([empty, full], [], {multiple: true, maxFileSize: -1}), {accepted: [empty], rejected: [{file: full, reason: 'size'}]});
});

// Verify the exported defaults as consumer-facing labels, not exact copy or implementation syntax.
const requireLabels = names => {
  for (const name of names) {
    assert.equal(typeof fileUploadLabels[name], 'string', name);
    assert.ok(fileUploadLabels[name].trim().length > 0, name);
  }
};
test('default upload controls have meaningful accessible names and identify the target file', () => {
  requireLabels(['label', 'pick', 'drop', 'upload', 'remove', 'cancel', 'retry', 'progress', 'addImages']);
  const sample = file('contract.txt');
  for (const name of ['remove', 'cancel', 'retry', 'progress']) {
    assert.ok(fileLabel(fileUploadLabels[name], sample).includes(sample.name), name);
    assert.ok(!fileLabel(fileUploadLabels[name], sample).includes('{name}'), name);
  }
});

test('default upload states and rejection reasons remain nonempty and distinguishable', () => {
  const states = ['queued', 'selected', 'uploading', 'uploaded', 'error', 'cancelled'];
  const reasons = ['type', 'size', 'limit', 'duplicate'];
  requireLabels([...states, ...reasons]);
  for (const names of [states, reasons]) assert.equal(new Set(names.map(name => fileUploadLabels[name])).size, names.length);
});

test('default attachment and image summaries identify limits and counts', () => {
  requireLabels(['attachments', 'imagesLabel', 'maxSize', 'fileCount']);
  assert.ok(fileUploadLabels.maxSize.includes('{size}'));
  assert.ok(fileUploadLabels.fileCount.includes('{count}'));
});
