import test from 'node:test';
import assert from 'node:assert/strict';
import {assertDeepIdentity} from './support/identity.mjs';
import {createFileUploadQueue} from '../dist/index.js';
const file=(name,type='text/plain')=>new File(['x'],name,{type,lastModified:1});
const names=q=>q.getSnapshot().items.map(item=>item.file.name);
test('changing selection mode in rejection callback prevents obsolete multiple adoption',()=>{
 const a=file('a.txt'),b=file('b.txt'),bad=file('bad.png','image/png'),changes=[];
 const q=createFileUploadQueue({multiple:true,accept:'text/plain'},{onChange:next=>changes.push(next),onReject:()=>q.configure({multiple:false})});
 try{const result=q.add([a,b,bad]);assertDeepIdentity(result.accepted,[a,b]);assert.deepEqual(names(q),[]);assert.deepEqual(changes,[]);q.add([a,b]);assert.deepEqual(names(q),['a.txt']);}finally{q.destroy()}
});
test('changing a limit during validation cannot adopt a batch under the old rules',()=>{
 const a=file('a.txt');let once=true;const q=createFileUploadQueue({multiple:true,allow(){if(once){once=false;q.configure({maxFiles:0});}return true;}});
 try{assertDeepIdentity(q.add([a]).accepted,[a]);assert.deepEqual(names(q),[]);assert.deepEqual(q.add([a]).rejected.map(x=>x.reason),['limit']);}finally{q.destroy()}
});
test('a newer validation operation cannot have its rejection list replaced by an older one',()=>{
 const a=file('a.txt'),bad=file('bad.png','image/png');let once=true;const q=createFileUploadQueue({multiple:true,accept:'text/plain',allow(){if(once){once=false;q.add([bad]);}return true;}});
 try{q.add([a]);assert.deepEqual(names(q),[]);assertDeepIdentity(q.getSnapshot().rejections.map(x=>x.file),[bad]);}finally{q.destroy()}
});
test('superseded local adoption must not automatically upload an externally adopted file',()=>{
 const a=file('a.txt'),external=file('external.txt'),calls=[],changes=[];
 const q=createFileUploadQueue({multiple:true,autoUpload:true,upload:async f=>calls.push(f)},{onChange:next=>changes.push(next)});
 let once=true;const stop=q.subscribe(()=>{if(once&&q.getSnapshot().items.some(item=>item.file===a)){once=false;q.setFiles([external,a]);}});
 try{q.add([a]);assert.deepEqual(names(q),['external.txt','a.txt']);assert.deepEqual(calls,[]);assert.deepEqual(changes,[]);assert.equal(q.getSnapshot().activeCount,0);}finally{stop();q.destroy()}
});
test('reconfiguration of transport and concurrency alone does not invalidate selection',()=>{
 const a=file('a.txt'),bad=file('bad.png','image/png'),calls=[];const q=createFileUploadQueue({multiple:true,accept:'text/plain',autoUpload:true},{onReject(){q.configure({concurrency:1,upload:async f=>calls.push(f)});}});
 try{q.add([a,bad]);assert.deepEqual(names(q),['a.txt']);assertDeepIdentity(calls,[a]);}finally{q.destroy()}
});
test('equal authoritative updates in onChange do not suppress normal auto-upload',()=>{
 const a=file('a.txt'),calls=[];const q=createFileUploadQueue({autoUpload:true,upload:async f=>calls.push(f)},{onChange:next=>q.setFiles(next)});
 try{q.add([a]);assertDeepIdentity(calls,[a]);assert.deepEqual(names(q),['a.txt']);}finally{q.destroy()}
});
