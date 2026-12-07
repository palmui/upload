import test from 'node:test';
import assert from 'node:assert/strict';
import {createFileSizeFormatter,mountFileUpload,mountFileDropzone,mountImageUpload} from '../dist/index.js';
test('renderer entry is SSR-safe and size formatting handles invalid input and locale',()=>{
 for(const mount of [mountFileUpload,mountFileDropzone,mountImageUpload])assert.equal(typeof mount,'function');
 const format=createFileSizeFormatter('en-US');
 assert.match(format(1024),/^1\s?kB$/);assert.match(format(0),/^0\s?byte/);
 assert.equal(format(NaN),format(0));assert.equal(format(-5),format(0));
 assert.ok(createFileSizeFormatter('invalid_locale')(2048));
});
