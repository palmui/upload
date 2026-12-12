import test from 'node:test';
import assert from 'node:assert/strict';
import {createFileSizeFormatter,mountFileUpload,mountFileDropzone,mountImageUpload} from '../dist/index.js';

test('renderer entry is SSR-safe without a browser document',()=>{
 for(const mount of [mountFileUpload,mountFileDropzone,mountImageUpload])assert.equal(typeof mount,'function');
});

const normalize=value=>value.replace(/\s+/gu,' ').trim();
const format=createFileSizeFormatter('en-US');
for(const [bytes,expected] of [
 [0,'0 byte'],[1,'1 byte'],[1023,'1,023 byte'],[1024,'1 kB'],
 [1536,'1.5 kB'],[1048576,'1 MB'],[1572864,'1.5 MB'],
 [1073741824,'1 GB'],[1099511627776,'1,024 GB'],
])test(`file size ${bytes} bytes uses the existing binary scale and en-US label`,()=>{
 assert.equal(normalize(format(bytes)),expected);
});
for(const invalid of [NaN,Infinity,-Infinity,-5])test(`file size ${String(invalid)} is normalized to zero`,()=>{
 assert.equal(normalize(format(invalid)),'0 byte');
});

test('invalid locale falls back to English unit formatting',()=>{
 const fallback=createFileSizeFormatter('invalid_locale');
 assert.equal(normalize(fallback(2048)),'2 kB');
});

test('Russian locale formats the fractional binary size using localized separators and units',()=>{
 const russian=createFileSizeFormatter('ru-RU');
 assert.equal(normalize(russian(1536)),'1,5 кБ');
});

test('omitted locale uses the existing Russian default',()=>{
 assert.equal(normalize(createFileSizeFormatter()(1536)),'1,5 кБ');
});
