import test from 'node:test';
import assert from 'node:assert/strict';
import {createFileUploadQueue,validateFiles,fileLimit,isImage} from '../dist/index.js';
const f=(name,type='text/plain',size=1,lastModified=1)=>new File(['x'.repeat(size)],name,{type,lastModified});
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const statuses=q=>q.getSnapshot().items.map(i=>i.status);
test('validation accepts MIME wildcards and case-insensitive extensions, enforces limits and duplicate metadata',()=>{
 const original=f('one.txt'), duplicate=f('one.txt'), png=f('a.PNG','',2), oversized=f('b.txt','text/plain',9), invalid=f('a.exe','application/octet-stream');
 const result=validateFiles([duplicate,png,oversized,invalid,f('c.txt')],[original],{multiple:true,accept:'.png,text/*',maxFiles:2,maxFileSize:5});
 assert.deepEqual(result.accepted,[png]);assert.deepEqual(result.rejected.map(x=>x.reason),['duplicate','size','type','limit']);
 assert.equal(isImage(png),true);assert.equal(fileLimit({multiple:true,maxFiles:-1}),0);assert.equal(fileLimit({multiple:false,maxFiles:0}),1);
 assert.ok(Object.isFrozen(result.accepted));assert.ok(Object.isFrozen(result.rejected[0]));
});
test('queue schedules at most the configured logical concurrency and clamps progress',async()=>{
 const tasks=[],files=[f('1'),f('2'),f('3')],q=createFileUploadQueue({multiple:true,concurrency:2,autoUpload:true,upload:(file,ctx)=>{const task=deferred();tasks.push({file,ctx,...task});return task.promise}});
 q.add(files);assert.deepEqual(statuses(q),['uploading','uploading','queued']);assert.equal(q.getSnapshot().waitingCount,1);
 tasks[0].ctx.onProgress(130);tasks[0].ctx.onProgress(NaN);assert.equal(q.getSnapshot().items[0].progress,100);
 tasks[0].resolve('done');await turn();assert.deepEqual(statuses(q),['uploaded','uploading','uploading']);
 tasks[1].resolve();tasks[2].resolve();await turn();assert.deepEqual(statuses(q),['uploaded','uploaded','uploaded']);
 assert.equal(q.getSnapshot().activeCount,0);assert.ok(Object.isFrozen(q.getSnapshot().items[0]));q.destroy();
});
test('abort, retry and stale completion are isolated even when the transport ignores AbortSignal',async()=>{
 const tasks=[],success=[],file=f('1'),q=createFileUploadQueue({upload:(f,ctx)=>{const d=deferred();tasks.push({...d,ctx});return d.promise}},{onSuccess:(file,result)=>success.push(result)});
 q.add([file]);q.uploadAll();const id=q.getSnapshot().items[0].id;q.cancel(id);assert.equal(tasks[0].ctx.signal.aborted,true);
 q.retry(id);tasks[0].ctx.onProgress(77);tasks[0].resolve('stale');await turn();
 assert.deepEqual(statuses(q),['uploading']);assert.equal(q.getSnapshot().items[0].progress,null);assert.deepEqual(success,[]);
 tasks[1].resolve('fresh');await turn();assert.deepEqual(success,['fresh']);q.destroy();
});
test('single selection replacement aborts removed uploads, destroy aborts retained uploads',async()=>{
 const tasks=[],q=createFileUploadQueue({autoUpload:true,upload:(file,ctx)=>{tasks.push(ctx);return new Promise(()=>{})}});
 const a=f('a'),b=f('b');q.add([a]);const first=q.getSnapshot().items[0].id;q.add([b]);assert.notEqual(q.getSnapshot().items[0].id,first);assert.ok(tasks[0].signal.aborted);
 q.destroy();q.destroy();assert.ok(tasks[1].signal.aborted);q.add([a]);assert.equal(tasks.length,2);
});
test('controlled additions are proposals, adoption preserves identity and starts only explicitly enqueued files',()=>{
 const proposals=[],tasks=[],a=f('a'),b=f('b'),q=createFileUploadQueue({multiple:true,controlled:true,autoUpload:true,upload:(f,c)=>{tasks.push(f);return new Promise(()=>{})}},{onChange:next=>proposals.push(next)});
 q.add([a,b]);assert.equal(q.getSnapshot().items.length,0);assert.deepEqual(proposals[0],[a,b]);
 q.setFiles([a]);q.enqueue([a,b]);assert.deepEqual(tasks,[a]);const item=q.getSnapshot().items[0];q.setFiles([a,a]);assert.equal(q.getSnapshot().items[0],item);
 q.remove(item.id);assert.deepEqual(proposals[1],[]);assert.equal(q.getSnapshot().items.length,1);q.setFiles([]);assert.equal(q.getSnapshot().activeCount,0);q.destroy();
});
test('disabled pauses queued requests, changing transport/concurrency resumes them and failures can retry',async()=>{
 const tasks=[],q=createFileUploadQueue({files:[f('a'),f('b')],concurrency:1,upload:(file,ctx)=>{const d=deferred();tasks.push(d);return d.promise}});
 q.uploadAll();q.configure({disabled:true});tasks[0].reject(new Error('offline'));await turn();
 assert.deepEqual(statuses(q),['error','queued']);assert.equal(tasks.length,1);q.configure({disabled:false});assert.equal(tasks.length,2);
 q.retry(q.getSnapshot().items[0].id);tasks[1].resolve();await turn();assert.equal(tasks.length,3);tasks[2].resolve();await turn();assert.deepEqual(statuses(q),['uploaded','uploaded']);q.destroy();
});
test('subscriber and event exceptions cannot misclassify successful uploads or stall the queue',async()=>{
 const errors=[],q=createFileUploadQueue({multiple:true,autoUpload:true,concurrency:1,upload:async file=>file.name},{onSuccess(){throw Error('observer')},onObserverError:e=>errors.push(e)});
 q.subscribe(()=>{throw Error('subscriber')});q.add([f('a'),f('b')]);await turn();assert.deepEqual(statuses(q),['uploaded','uploaded']);assert.equal(q.getSnapshot().activeCount,0);assert.ok(errors.length>=2);q.destroy();
});
test('cancellation during uploading notification never starts the cancelled transport',()=>{
 let called=0;const q=createFileUploadQueue({upload:async()=>{called++}});
 q.add([f('a')]);const id=q.getSnapshot().items[0].id;q.subscribe(()=>{if(q.getSnapshot().items[0]?.status==='uploading')q.cancel(id)});
 q.uploadAll();assert.equal(called,0);assert.deepEqual(statuses(q),['cancelled']);q.destroy();
});

test('configuration and file replacement are atomic before scheduling',()=>{
 const first=f('first'),second=f('second'),tasks=[];
 const queue=createFileUploadQueue({files:[first],disabled:true,upload:(file,ctx)=>{tasks.push({file,ctx});return new Promise(()=>{});}});
 queue.configure({disabled:false,upload:undefined});
 queue.enqueue([first]);
 assert.equal(tasks.length,0);
 queue.configure({files:[second],upload:(file,ctx)=>{tasks.push({file,ctx});return new Promise(()=>{});}});
 assert.equal(tasks.length,0);
 assert.deepEqual(queue.getSnapshot().items.map(item=>item.file),[second]);
 queue.uploadAll();assert.equal(tasks.length,1);assert.equal(tasks[0].file,second);
 queue.destroy();
});

test('uncontrolled proposals cannot publish a stale file model after subscriber replacement',()=>{
 const first=f('first'),replacement=f('replacement'),changes=[];
 const q=createFileUploadQueue({multiple:true},{onChange:value=>changes.push([...value])});
 q.subscribe(()=>{if(q.getSnapshot().items.some(item=>item.file===first))q.setFiles([replacement]);});
 q.add([first]);assert.deepEqual(q.getSnapshot().items.map(item=>item.file),[replacement]);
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
