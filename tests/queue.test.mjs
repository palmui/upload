import test from 'node:test';
import assert from 'node:assert/strict';
import {assertDeepIdentity} from './support/identity.mjs';
import {createFileUploadQueue,validateFiles,fileLimit,isImage} from '../dist/index.js';
const f=(name,type='text/plain',size=1,lastModified=1)=>new File(['x'.repeat(size)],name,{type,lastModified});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const statuses=q=>q.getSnapshot().items.map(i=>i.status);
test('validation accepts MIME wildcards and case-insensitive extensions, enforces limits and duplicate metadata',()=>{
 const original=f('one.txt'), duplicate=f('one.txt'), png=f('a.PNG','',2), oversized=f('b.txt','text/plain',9), invalid=f('a.exe','application/octet-stream'), excess=f('c.txt');
 const result=validateFiles([duplicate,png,oversized,invalid,excess],[original],{multiple:true,accept:'.png,text/*',maxFiles:2,maxFileSize:5});
 assertDeepIdentity(result.accepted,[png]);assertDeepIdentity(result.rejected,[{file:duplicate,reason:'duplicate'},{file:oversized,reason:'size'},{file:invalid,reason:'type'},{file:excess,reason:'limit'}]);
 assert.equal(isImage(png),true);assert.equal(fileLimit({multiple:true,maxFiles:-1}),0);assert.equal(fileLimit({multiple:false,maxFiles:0}),1);
 assert.ok(Object.isFrozen(result.accepted));assert.ok(Object.isFrozen(result.rejected[0]));
});
test('queue schedules at most the configured logical concurrency and clamps progress',async()=>{
 const tasks=[],files=[f('1'),f('2'),f('3')],q=createFileUploadQueue({multiple:true,concurrency:2,autoUpload:true,upload:(file,ctx)=>{const task=deferred();tasks.push({file,ctx,...task});return task.promise}});
 try {
  q.add(files);
  assertDeepIdentity(tasks.map(task=>task.file),files.slice(0,2));
  assert.deepEqual(statuses(q),['uploading','uploading','queued']);
  assert.equal(q.getSnapshot().activeCount,2);assert.equal(q.getSnapshot().waitingCount,1);
  tasks[0].ctx.onProgress(130);assert.equal(q.getSnapshot().items[0].progress,100);
  const capped=q.getSnapshot();tasks[0].ctx.onProgress(NaN);assert.equal(q.getSnapshot(),capped);
  tasks[0].resolve('done');await turn();
  assertDeepIdentity(tasks.map(task=>task.file),files);
  assert.deepEqual(statuses(q),['uploaded','uploading','uploading']);
  assert.equal(q.getSnapshot().activeCount,2);assert.equal(q.getSnapshot().waitingCount,0);
  tasks[1].resolve();tasks[2].resolve();await turn();
  assertDeepIdentity(tasks.map(task=>task.file),files);
  assert.deepEqual(statuses(q),['uploaded','uploaded','uploaded']);
  assert.equal(q.getSnapshot().activeCount,0);assert.equal(q.getSnapshot().waitingCount,0);
  assert.ok(Object.isFrozen(q.getSnapshot().items[0]));
 }finally{q.destroy()}
});
test('abort, retry and stale completion are isolated even when the transport ignores AbortSignal',async()=>{
 const tasks=[],success=[],errors=[],seen=[],file=f('1'),q=createFileUploadQueue({upload:(f,ctx)=>{const d=deferred();tasks.push({...d,ctx});return d.promise}},{onSuccess:(file,result)=>success.push([file,result]),onError:(...args)=>errors.push(args)});
 const stop=q.subscribe(()=>seen.push(q.getSnapshot()));
 try{
  q.add([file]);q.uploadAll();const id=q.getSnapshot().items[0].id;
  assert.equal(tasks.length,1);q.cancel(id);assert.equal(tasks[0].ctx.signal.aborted,true);
  q.retry(id);assert.equal(tasks.length,2);assert.equal(tasks[1].ctx.signal.aborted,false);
  const retrying=q.getSnapshot(),notifications=seen.length;
  assert.deepEqual(retrying.items.map(item=>[item.id,item.status,item.progress]),[[id,'uploading',null]]);
  tasks[0].ctx.onProgress(77);tasks[0].resolve('stale');await turn();
  assert.equal(q.getSnapshot(),retrying);assert.equal(seen.length,notifications);assert.deepEqual(success,[]);assert.deepEqual(errors,[]);
  tasks[1].ctx.onProgress(35);assert.equal(q.getSnapshot().items[0].progress,35);
  tasks[1].resolve('fresh');await turn();
  assertDeepIdentity(success,[[file,'fresh']]);assert.deepEqual(errors,[]);
  assert.deepEqual(q.getSnapshot().items.map(item=>[item.id,item.status,item.progress]),[[id,'uploaded',100]]);
 }finally{stop();q.destroy()}
});
test('single selection replacement aborts removed uploads, destroy aborts retained uploads',()=>{
 const tasks=[],q=createFileUploadQueue({autoUpload:true,upload:(file,ctx)=>{tasks.push({file,ctx});return new Promise(()=>{})}});
 const a=f('a'),b=f('b');
 try {
  q.add([a]);const first=q.getSnapshot().items[0].id;
  assertDeepIdentity(tasks.map(task=>task.file),[a]);
  q.add([b]);const second=q.getSnapshot().items[0];
  assert.notEqual(second.id,first);assert.equal(second.file,b);assert.equal(second.status,'uploading');
  assertDeepIdentity(tasks.map(task=>task.file),[a,b]);
  assert.equal(tasks[0].ctx.signal.aborted,true);assert.equal(tasks[1].ctx.signal.aborted,false);
  assert.equal(q.getSnapshot().activeCount,1);assert.equal(q.getSnapshot().waitingCount,0);
  q.destroy();q.destroy();assert.equal(tasks[1].ctx.signal.aborted,true);
  assert.deepEqual(q.add([a]),{accepted:[],rejected:[]});
  assertDeepIdentity(tasks.map(task=>task.file),[a,b]);
 }finally{q.destroy()}
});
test('controlled additions are proposals, adoption preserves identity and starts only explicitly enqueued files',()=>{
 const proposals=[],tasks=[],a=f('a'),b=f('b'),q=createFileUploadQueue({multiple:true,controlled:true,autoUpload:true,upload:(f,c)=>{tasks.push(f);return new Promise(()=>{})}},{onChange:next=>proposals.push(next)});
 q.add([a,b]);assert.equal(q.getSnapshot().items.length,0);assertDeepIdentity(proposals[0],[a,b]);
 q.setFiles([a]);q.enqueue([a,b]);assertDeepIdentity(tasks,[a]);const item=q.getSnapshot().items[0];q.setFiles([a,a]);assert.equal(q.getSnapshot().items[0],item);
 q.remove(item.id);assert.deepEqual(proposals[1],[]);assert.equal(q.getSnapshot().items.length,1);q.setFiles([]);assert.equal(q.getSnapshot().activeCount,0);q.destroy();
});
test('disabled pauses queued requests, enabling resumes them and failures can retry',async()=>{
 const tasks=[],files=[f('a'),f('b')],errors=[],failure=new Error('offline');
 const q=createFileUploadQueue({files,concurrency:1,upload:(file,ctx)=>{const d=deferred();tasks.push({file,ctx,...d});return d.promise}},{onError:(...args)=>errors.push(args)});
 try {
  q.uploadAll();q.configure({disabled:true});
  assertDeepIdentity(tasks.map(task=>task.file),[files[0]]);assert.equal(tasks[0].ctx.signal.aborted,false);
  tasks[0].reject(failure);await turn();
  assert.deepEqual(statuses(q),['error','queued']);assertDeepIdentity(errors,[[files[0],failure]]);
  assert.equal(tasks.length,1);assert.equal(q.getSnapshot().activeCount,0);assert.equal(q.getSnapshot().waitingCount,1);
  q.configure({disabled:false});assertDeepIdentity(tasks.map(task=>task.file),files);
  q.retry(q.getSnapshot().items[0].id);assert.equal(tasks.length,2);
  tasks[1].resolve();await turn();assertDeepIdentity(tasks.map(task=>task.file),[files[0],files[1],files[0]]);
  tasks[2].resolve();await turn();assert.deepEqual(statuses(q),['uploaded','uploaded']);
  assert.equal(q.getSnapshot().activeCount,0);assert.equal(q.getSnapshot().waitingCount,0);
  assertDeepIdentity(errors,[[files[0],failure]]);
 }finally{q.destroy()}
});
test('subscriber and event exceptions cannot misclassify successful uploads or stall the queue',async()=>{
 const errors=[],completed=[],failed=[],seen=[],successFailure=new Error('observer'),subscriberFailure=new Error('subscriber'),files=[f('a'),f('b')];
 const q=createFileUploadQueue({multiple:true,autoUpload:true,concurrency:1,upload:async file=>file.name},{onSuccess(file,result){completed.push([file,result]);throw successFailure},onError:(...args)=>failed.push(args),onObserverError:e=>errors.push(e)});
 const stopBad=q.subscribe(()=>{throw subscriberFailure}),stopGood=q.subscribe(()=>seen.push(q.getSnapshot()));
 try{
  q.add(files);await turn();assert.deepEqual(statuses(q),['uploaded','uploaded']);assert.equal(q.getSnapshot().activeCount,0);
  assertDeepIdentity(completed,files.map(file=>[file,file.name]));assert.deepEqual(failed,[]);
  assert.equal(errors.filter(error=>error===successFailure).length,2);
  const subscriberErrors=errors.filter(error=>error instanceof AggregateError);
  assert.ok(subscriberErrors.length>0);for(const error of subscriberErrors)assertDeepIdentity(error.errors,[subscriberFailure]);
  assert.equal(seen.at(-1),q.getSnapshot());assert.ok(seen.some(state=>state.items[1]?.status==='uploading'));
 }finally{stopBad();stopGood();q.destroy()}
});
test('cancellation during uploading notification never starts the cancelled transport',()=>{
 let called=0,entered=0;const q=createFileUploadQueue({upload:async()=>{called++}});
 q.add([f('a')]);const id=q.getSnapshot().items[0].id;
 const stop=q.subscribe(()=>{if(q.getSnapshot().items[0]?.status==='uploading'){entered++;q.cancel(id)}});
 q.uploadAll();assert.equal(entered,1);assert.equal(called,0);assert.deepEqual(statuses(q),['cancelled']);
 assert.equal(q.getSnapshot().activeCount,0);
 stop();q.retry(id);assert.equal(called,1);assert.deepEqual(statuses(q),['uploading']);q.destroy();
});

test('configuration and file replacement are atomic before scheduling',()=>{
 const first=f('first'),second=f('second'),tasks=[];
 const queue=createFileUploadQueue({files:[first],disabled:true,upload:(file,ctx)=>{tasks.push({file,ctx});return new Promise(()=>{});}});
 queue.configure({disabled:false,upload:undefined});
 queue.enqueue([first]);
 assert.equal(tasks.length,0);
 queue.configure({files:[second],upload:(file,ctx)=>{tasks.push({file,ctx});return new Promise(()=>{});}});
 assert.equal(tasks.length,0);
 assertDeepIdentity(queue.getSnapshot().items.map(item=>item.file),[second]);
 queue.uploadAll();assert.equal(tasks.length,1);assert.equal(tasks[0].file,second);
 queue.destroy();
});

test('uncontrolled proposals cannot publish a stale file model after subscriber replacement',()=>{
 const first=f('first'),replacement=f('replacement'),changes=[];
 const q=createFileUploadQueue({multiple:true},{onChange:value=>changes.push([...value])});
 q.subscribe(()=>{if(q.getSnapshot().items.some(item=>item.file===first))q.setFiles([replacement]);});
 q.add([first]);assertDeepIdentity(q.getSnapshot().items.map(item=>item.file),[replacement]);
 assert.deepEqual(changes,[]);
 q.destroy();
});

test('retired uploads detach progress and observe late transport rejections',async()=>{
 const tasks=[],errors=[],changes=[];
 const q=createFileUploadQueue({files:[f('a'),f('b')],concurrency:1,upload:(file,ctx)=>{
   const task=deferred();tasks.push({...task,ctx});return task.promise;
 }},{onError:(...args)=>errors.push(args)});
 q.subscribe(()=>changes.push(q.getSnapshot()));
 q.uploadAll();
 const first=q.getSnapshot().items[0].id;
 q.cancel(first);
 assert.equal(tasks.length,2);
 await turn();
 const snapshot=q.getSnapshot(),notifications=changes.length;
 tasks[0].ctx.onProgress(90);
 tasks[0].reject(new Error('late rejection after cancellation'));
 await turn();
 assert.equal(q.getSnapshot(),snapshot);
 assert.equal(changes.length,notifications);
 assert.deepEqual(errors,[]);
 tasks[1].resolve('done');
 await turn();
 assert.deepEqual(statuses(q),['cancelled','uploaded']);
 q.destroy();
});

test('validation applies exact byte limits and metadata-based duplicates without mutating inputs',()=>{
 const original=f('file.txt','text/plain',5,1),same=f('file.txt','text/plain',5,1),newTime=f('file.txt','text/plain',5,2),newSize=f('file.txt','text/plain',4,1),over=f('large.txt','text/plain',6,1)
 const allowed=f('zero.txt','text/plain',0,1),blocked=f('blocked.txt','text/plain',1,1),wrongMime=f('wrong.bin','application/octet-stream',1,1)
 const existing=Object.freeze([original]),batch=Object.freeze([same,newTime,newSize,over,allowed,blocked,wrongMime])
 const result=validateFiles(batch,existing,{multiple:true,accept:'TEXT/PLAIN',maxFileSize:5},file=>file!==blocked)
 assertDeepIdentity(result.accepted,[newTime,newSize,allowed])
 assertDeepIdentity(result.rejected,[{file:same,reason:'duplicate'},{file:over,reason:'size'},{file:blocked,reason:'type'},{file:wrongMime,reason:'type'}])
 assert.equal(result.accepted[0],newTime);assert.equal(result.rejected[0].file,same)
 assertDeepIdentity(existing,[original]);assert.equal(batch.length,7)
 assertDeepIdentity(validateFiles([allowed,blocked],[],{multiple:true,maxFileSize:0}),{accepted:[allowed],rejected:[{file:blocked,reason:'size'}]})
 assert.equal(isImage(f('picture.png','text/plain')),false)
 assert.equal(isImage(f('picture.AVIF','')),true)
 assert.equal(isImage(f('picture.bin','image/png')),true)
});
