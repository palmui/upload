import test from 'node:test';
import assert from 'node:assert/strict';
import {createFileSizeFormatter,mountFileUpload,mountFileDropzone,mountImageUpload} from '../dist/index.js';
test('renderer entry is SSR-safe and size formatting handles invalid input and locale',()=>{
 for(const mount of [mountFileUpload,mountFileDropzone,mountImageUpload])assert.equal(typeof mount,'function');
 const format=createFileSizeFormatter('en-US');
 const normalize=value=>value.replace(/\s+/gu,' ').trim();
 for(const [bytes,expected] of [
  [0,'0 byte'],[1,'1 byte'],[1023,'1,023 byte'],[1024,'1 kB'],
  [1536,'1.5 kB'],[1048576,'1 MB'],[1572864,'1.5 MB'],
  [1073741824,'1 GB'],
 ])assert.equal(normalize(format(bytes)),expected);
 for(const invalid of [NaN,Infinity,-Infinity,-5])assert.equal(format(invalid),format(0));
 const fallback=createFileSizeFormatter('invalid_locale');
 assert.equal(normalize(fallback(2048)),'2 kB');
 const russian=createFileSizeFormatter('ru-RU');
 assert.equal(normalize(russian(1536)),'1,5 кБ');
});
