import { createStore, type ReadableStore } from '@palmui/core';
import { validateFiles } from './validation.js';
import type { FileUploadItem, FileUploadQueueOptions, FileUploadQueueEvents, FileUploadQueueState, FileValidationResult, FileUploadTransport } from './types.js';

export interface FileUploadQueue extends ReadableStore<FileUploadQueueState> {
  /** Update configuration and optionally replace files before scheduling. */
  configure(options: Partial<FileUploadQueueOptions>): void;
  setFiles(files: readonly File[]): void;
  add(files: readonly File[]): FileValidationResult;
  remove(id: string): void;
  /** Enqueue adopted files, including controlled additions after their parent commits the model. */
  enqueue(files?: readonly File[]): void;
  uploadAll(): void;
  cancel(id: string): void;
  retry(id: string): void;
  destroy(): void;
}
const immutable=<T>(values:readonly T[]):readonly T[]=>Object.freeze([...values]);
const emptyResult:FileValidationResult=Object.freeze({accepted:immutable<File>([]),rejected:immutable<never>([])});
const same=<T>(left:readonly T[],right:readonly T[])=>left.length===right.length&&left.every((item,i)=>Object.is(item,right[i]));

// Transport code may keep onProgress after a transfer has retired. Create its
// closure outside the queue/async task scope so clearing the cell releases
// the queue context as well as preventing further progress notifications.
function createProgressRelay(progress:((percent:number)=>void)|undefined){
  return {onProgress:(percent:number)=>progress?.(percent),detach:()=>{progress=undefined;}};
}

/** Framework-independent file ownership and upload scheduling. No DOM access. */
export function createFileUploadQueue(initial:FileUploadQueueOptions={},events:FileUploadQueueEvents={}):FileUploadQueue {
  const {files:initialFiles,...configuration}=initial;
  let options={...configuration},disposed=false,pumping=false,sequence=0,selectionRevision=0;
  let items:readonly FileUploadItem[]=immutable([...new Set(initialFiles??[])].map(file=>Object.freeze({id:String(++sequence),file,status:'queued' as const,progress:null})));
  let rejections:FileUploadQueueState['rejections']=immutable([]);
  const waiting=new Set<string>(),active=new Map<string,AbortController>();
  const files=()=>items.map(item=>item.file);
  const state=():FileUploadQueueState=>Object.freeze({items,rejections,canUpload:!options.disabled&&Boolean(options.upload)&&items.some(item=>item.status==='queued'&&!waiting.has(item.id)),activeCount:active.size,waitingCount:waiting.size});
  const store=createStore<FileUploadQueueState>(state());
  function observerError(error:unknown){try{events.onObserverError?.(error);}catch{/* Observers cannot own the scheduler. */}}
  function notify<T extends unknown[]>(callback:((...args:T)=>void)|undefined,...args:T){try{callback?.(...args);}catch(error){observerError(error);}}
  function publish(){
    if(disposed)return;
    const previous=store.getSnapshot(),next=state();
    if(previous.items===next.items&&previous.rejections===next.rejections&&previous.canUpload===next.canUpload&&previous.activeCount===next.activeCount&&previous.waitingCount===next.waitingCount)return;
    try{store.setSnapshot(next);}catch(error){observerError(error);}
  }
  function patch(id:string,change:Partial<Pick<FileUploadItem,'status'|'progress'>>){
    const old=items.find(item=>item.id===id);
    if(!old||Object.entries(change).every(([key,value])=>Object.is(old[key as keyof FileUploadItem],value)))return;
    items=immutable(items.map(item=>item.id===id?Object.freeze({...item,...change}):item));
  }
  function detach(id:string){
    waiting.delete(id);
    const token=active.get(id);active.delete(id);return token;
  }
  function adoptFiles(next:readonly File[]):number{
    if(disposed)return selectionRevision;
    const unique=[...new Set(next)];
    if(same(files(),unique))return selectionRevision;
    const ticket=++selectionRevision;
    const previous=new Map(items.map(item=>[item.file,item]));
    const retained=new Set(unique),abort:AbortController[]=[];
    for(const [file,item] of previous){if(!retained.has(file)){const token=detach(item.id);if(token)abort.push(token);}}
    items=immutable(unique.map(file=>previous.get(file)??Object.freeze({id:String(++sequence),file,status:'queued' as const,progress:null})));
    publish();
    for(const token of abort)token.abort();
    pump();
    return ticket;
  }
  function setFiles(next:readonly File[]){adoptFiles(next);}
  function propose(next:readonly File[]):boolean{
    if(disposed)return false;
    const ticket=options.controlled?selectionRevision:adoptFiles(next);
    // Do not publish or upload a selection superseded during adoption.
    if(disposed||selectionRevision!==ticket)return false;
    notify(events.onChange,immutable(next));
    return !disposed&&selectionRevision===ticket;
  }
  function add(batch:readonly File[]):FileValidationResult{
    if(disposed||options.disabled||!batch.length)return emptyResult;
    const ticket=++selectionRevision,previous=files();
    const result=validateFiles(batch,previous,options,options.allow);
    // Validation callbacks and observers can supersede this selection attempt.
    if(disposed||selectionRevision!==ticket)return result;
    rejections=result.rejected;publish();
    if(disposed||selectionRevision!==ticket)return result;
    if(result.rejected.length)notify(events.onReject,result.rejected);
    if(disposed||selectionRevision!==ticket||options.disabled||!result.accepted.length)return result;
    const controlled=Boolean(options.controlled);
    const committed=propose(options.multiple?[...previous,...result.accepted]:result.accepted);
    if(committed&&!controlled&&options.autoUpload)enqueue(result.accepted);
    return result;
  }
  function remove(id:string){
    if(disposed||options.disabled||!items.some(item=>item.id===id))return;
    selectionRevision++;
    propose(items.filter(item=>item.id!==id).map(item=>item.file));
  }
  function enqueue(selected?:readonly File[]){
    if(disposed||options.disabled)return;
    const wanted=selected===undefined?undefined:new Set(selected);
    for(const item of items)if(item.status==='queued'&&(!wanted||wanted.has(item.file)))waiting.add(item.id);
    publish();pump();
  }
  function uploadAll(){if(options.upload)enqueue();}
  function cancel(id:string){
    if(disposed||options.disabled||(!active.has(id)&&!waiting.has(id)))return;
    const token=detach(id);patch(id,{status:'cancelled',progress:null});publish();token?.abort();pump();
  }
  function retry(id:string){
    if(disposed||options.disabled||!options.upload)return;
    const item=items.find(value=>value.id===id);
    if(!item||item.status!=='error'&&item.status!=='cancelled')return;
    patch(id,{status:'queued',progress:null});waiting.add(id);publish();pump();
  }
  function limit(){const n=options.concurrency;return typeof n==='number'&&Number.isFinite(n)?Math.max(1,Math.floor(n)):2;}
  function pump(){
    if(pumping||disposed)return;
    pumping=true;
    try{
      while(!disposed&&!options.disabled&&options.upload&&active.size<limit()){
        const item=items.find(value=>waiting.has(value.id)&&value.status==='queued');
        if(!item)break;
        waiting.delete(item.id);
        const token=new AbortController();active.set(item.id,token);
        const transport=options.upload;
        patch(item.id,{status:'uploading',progress:null});publish();
        if(active.get(item.id)===token&&!disposed)void run(item,token,transport);
      }
    }finally{pumping=false;}
  }
  async function run(item:FileUploadItem,token:AbortController,transport:FileUploadTransport){
    const {id,file}=item;
    const current=()=>!disposed&&active.get(id)===token&&!token.signal.aborted;
    const cancelled=Symbol('cancelled');
    let result:unknown,failed=false;
    // A transport may ignore AbortSignal and never settle. Retire our own
    // awaiting task promptly and detach its progress callback on cancellation.
    const progress=createProgressRelay(percent=>{
      if(!current()||!Number.isFinite(percent))return;
      patch(id,{progress:Math.min(100,Math.max(0,percent))});publish();
    });
    let release=()=>{};
    const cancellation=new Promise<typeof cancelled>(resolve=>{
      const abort=()=>{progress.detach();resolve(cancelled);};
      token.signal.addEventListener('abort',abort,{once:true});
      release=()=>token.signal.removeEventListener('abort',abort);
      if(token.signal.aborted)abort();
    });
    try{
      result=await Promise.race([transport(file,{signal:token.signal,onProgress:progress.onProgress}),cancellation]);
      if(result===cancelled)return;
    }catch(error){failed=true;result=error;}
    finally{progress.detach();release();}
    if(!current())return;
    active.delete(id);
    patch(id,{status:failed?'error':'uploaded',progress:failed?null:100});publish();
    try{
      if(!disposed&&items.some(value=>value.id===id&&value.status===(failed?'error':'uploaded'))){
        if(failed)notify(events.onError,file,result);
        else notify(events.onSuccess,file,result);
      }
    }finally{pump();}
  }
  return {
    getSnapshot:store.getSnapshot,subscribe:store.subscribe,setFiles,add,remove,enqueue,uploadAll,cancel,retry,
    configure(next){
      if(disposed)return;
      const {files,...configuration}=next;
      const merged={...options,...configuration};
      if((['accept','multiple','maxFiles','maxFileSize','allow','controlled','disabled'] as const)
        .some(key=>!Object.is(options[key],merged[key])))selectionRevision++;
      options=merged;
      if(Object.hasOwn(next,'files'))setFiles(files??[]);
      publish();pump();
    },
    destroy(){
      if(disposed)return;disposed=true;
      const tokens=[...active.values()];active.clear();waiting.clear();store.destroy();
      for(const token of tokens)token.abort();
    },
  };
}
