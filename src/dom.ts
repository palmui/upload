import { createCleanupScope, type CleanupScope, type ReadableStore } from '@palmui/core';
import { createFileUploadQueue } from './queue.js';
import { fileUploadLabels, fileLabel } from './labels.js';
import { imageAccept, isImage } from './validation.js';
import type { FileUploadItem, FileUploadQueueOptions, FileUploadQueueEvents, FileUploadQueueState, FileValidationResult, FileUploadLabels } from './types.js';

export type UploadMode = 'field' | 'dropzone' | 'images';
export interface NativeUploadOptions extends FileUploadQueueOptions, FileUploadQueueEvents {
  label?: string | undefined;
  hint?: string | undefined;
  appearance?: 'subtle' | 'filled' | 'transparent' | 'transparent-strong' | 'borderless' | 'borderless-raised' | undefined;
  size?: 'sm' | 'md' | 'lg' | undefined;
  locale?: string | undefined;
  labels?: Partial<FileUploadLabels> | undefined;
}
export interface NativeUploadBinding extends ReadableStore<FileUploadQueueState> {
  readonly input: HTMLInputElement;
  pick(): void;
  focus(options?: FocusOptions): void;
  add(files: readonly File[]): FileValidationResult;
  setFiles(files: readonly File[]): void;
  enqueue(files?: readonly File[]): void;
  uploadAll(): void;
  remove(id: string): void;
  cancel(id: string): void;
  retry(id: string): void;
  update(options: Partial<NativeUploadOptions>): void;
  destroy(): void;
}
const mounted = new WeakSet<HTMLElement>();
let sequence = 0;
const iconPaths = {
  clip: 'M15 7l-6.5 6.5a2 2 0 0 0 3 3L19 9a4 4 0 0 0-6-6l-9 9a6 6 0 0 0 8.5 8.5L21 12',
  upload: 'M12 16V4m-5 5l5-5 5 5M4 16v4h16v-4',
  photo: 'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 8h.01',
  audio: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1M12 19v3m-4 0h8',
  plus: 'M12 5v14M5 12h14',
  remove: 'M6 6l12 12M18 6L6 18',
  cancel: 'M7 7h10v10H7z',
  retry: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
} as const;
type Icon = keyof typeof iconPaths;
const text = (node: HTMLElement, value: string) => { if (node.textContent !== value) node.textContent = value; };

export function createFileSizeFormatter(locale = 'ru'): (bytes: number) => string {
  let language = locale;
  try { language = Intl.getCanonicalLocales(locale)[0] ?? 'en'; } catch (error) { if (!(error instanceof RangeError)) throw error; language = 'en'; }
  const units = ['byte','kilobyte','megabyte','gigabyte'] as const;
  const formatters = units.map(unit => new Intl.NumberFormat(language,{style:'unit',unit,unitDisplay:'short',maximumFractionDigits:1}));
  return bytes => {
    const n = Number.isFinite(bytes) ? Math.max(0,bytes) : 0;
    const index = n >= 1 ? Math.min(units.length-1,Math.floor(Math.log(n)/Math.log(1024))) : 0;
    return formatters[index]!.format(n/1024**index);
  };
}
interface RowView {
  readonly node: HTMLLIElement;
  readonly file: File;
  update(item: FileUploadItem): void;
  destroy(): void;
}

/** All three renderers share the independent scheduler; no transport is started by mounting. */
export function mountUpload(host: HTMLElement, mode: UploadMode, initial: NativeUploadOptions = {}): NativeUploadBinding {
  const doc = host.ownerDocument, view = doc.defaultView;
  if (!view || !host.isConnected || mounted.has(host)) throw new Error('Upload requires a connected, unbound host');
  if (mode !== 'field' && mode !== 'dropzone' && mode !== 'images') throw new TypeError('Invalid upload mode');
  const scope = createCleanupScope();
  let options = {...initial}, disposed = false, dragDepth = 0;
  let labels = resolveLabels(), sizeOf = createFileSizeFormatter(options.locale);
  function resolveLabels(): Required<FileUploadLabels> {
    return {...fileUploadLabels,...Object.fromEntries(Object.entries(options.labels??{}).filter(([,v])=>typeof v==='string'))};
  }
  function queueOptions(): Omit<FileUploadQueueOptions,'files'> {
    return {accept: options.accept || (mode==='images'?imageAccept:undefined),multiple:options.multiple??mode!=='field',
      maxFiles:options.maxFiles,maxFileSize:options.maxFileSize,upload:options.upload,autoUpload:options.autoUpload??mode!=='field',
      concurrency:options.concurrency,disabled:options.disabled,controlled:options.controlled,
      allow:file=>(mode!=='images'||isImage(file))&&(!options.allow||options.allow(file))};
  }
  const queue=createFileUploadQueue({...queueOptions(),files:options.files},{
    onChange:files=>options.onChange?.(files),onReject:rejected=>options.onReject?.(rejected),
    onSuccess:(file,result)=>options.onSuccess?.(file,result),onError:(file,error)=>options.onError?.(file,error),
    onObserverError:error=>options.onObserverError?.(error),
  });
  const el=<K extends keyof HTMLElementTagNameMap>(tag:K,cls='')=>{const node=doc.createElement(tag);node.className=cls;return node;};
  function on<K extends keyof HTMLElementEventMap>(owner:CleanupScope,target:HTMLElement,event:K,fn:(event:HTMLElementEventMap[K])=>void) {
    target.addEventListener(event,fn);owner.add(()=>target.removeEventListener(event,fn));
  }
  function icon(kind:Icon,size=18){
    const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('width',String(size));svg.setAttribute('height',String(size));
    svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','2');
    svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');svg.setAttribute('aria-hidden','true');
    const path=doc.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',iconPaths[kind]);svg.append(path);return svg;
  }
  function action(kind: 'remove'|'cancel'|'retry',extraClass='',secondary=false){
    const button=el('button','palm-ui-button palm-ui-button--icon palm-ui-button--sm palm-ui-button--'+(secondary?'secondary':'ghost')+' palm-ui-file-upload__action'+(extraClass?' '+extraClass:''));
    button.type='button';button.dataset.action=kind;button.dataset.effect='bloom';
    const content=el('span','palm-ui-button__content'),glyph=el('span','palm-ui-button__icon');glyph.setAttribute('aria-hidden','true');
    glyph.append(icon(kind));content.append(glyph);button.append(content);return button;
  }
  let id:string;const tree=host.getRootNode() as Document|ShadowRoot;
  do{id='palm-ui-native-upload-'+ ++sequence;}while(tree.getElementById?.(id+'-pick')||tree.getElementById?.(id+'-hint')||tree.getElementById?.(id+'-value'));
  const root=el('section','palm-ui-file-upload palm-ui-file-upload--native');root.dataset.mode=mode;root.setAttribute('role','group');
  const input=el('input');input.type='file';input.hidden=true;
  const picker=el('button');picker.type='button';picker.dataset.uploadPicker='';picker.id=id+'-pick';
  const title=el(mode==='field'?'label':'span','palm-ui-field__label');
  if(title.tagName==='LABEL')(title as HTMLLabelElement).htmlFor=picker.id;
  const value=el('span','palm-ui-file-upload__field-value');value.id=id+'-value';
  const prompt=el('span','palm-ui-file-upload__drop-prompt');prompt.id=id+'-drop';
  const hint=el('span',mode==='field'?'palm-ui-field__hint':'palm-ui-file-upload__hint');hint.id=id+'-hint';
  const field=el('div','palm-ui-field palm-ui-field--standard'),hintFooter=el('div','palm-ui-field__footer');
  const dropzone=el('div','palm-ui-file-upload__dropzone');
  const heading=el('div','palm-ui-image-upload__heading');
  const errors=el('div','palm-ui-file-upload__errors');errors.setAttribute('role','alert');errors.hidden=true;
  const rejectedList=el('ul');errors.append(rejectedList);
  const attachments=el('div','palm-ui-file-upload__attachments');
  const attachmentTitle=el('span','palm-ui-file-upload__attachments-label');
  const list=el('ul',mode==='images'?'palm-ui-image-upload__grid':'palm-ui-file-upload__list');list.setAttribute('role','list');
  const addTile=el('li');addTile.setAttribute('role','presentation');
  const footer=el('div','palm-ui-file-upload__footer'),upload=el('button','palm-ui-button palm-ui-button--primary'),uploadText=el('span','palm-ui-button__content');
  upload.type='button';upload.append(uploadText);footer.append(upload);
  root.append(input);
  if(mode==='field'){
    picker.className='palm-ui-input palm-ui-file-upload__field';
    const glyph=el('span','palm-ui-file-upload__file-icon');glyph.setAttribute('aria-hidden','true');glyph.append(icon('clip'));
    picker.append(glyph,value,icon('upload'));hintFooter.append(hint);field.append(title,picker,hintFooter);root.append(field);
  }else if(mode==='dropzone'){
    picker.className='palm-ui-file-upload__drop-button';
    const glyph=el('span','palm-ui-file-upload__drop-icon');glyph.setAttribute('aria-hidden','true');glyph.append(icon('upload',20));
    picker.append(glyph,prompt,hint);dropzone.append(picker);root.append(dropzone);
  }else{
    heading.append(title,hint);root.append(heading);picker.className='palm-ui-image-upload__add';
    const glyph=el('span');glyph.setAttribute('aria-hidden','true');glyph.append(icon('plus',24));picker.append(glyph);addTile.append(picker);list.append(addTile);
  }
  root.append(errors);
  if(mode==='images')root.append(list);
  else{if(mode==='dropzone')attachments.append(attachmentTitle);attachments.append(list);root.append(attachments);}
  root.append(footer);

  function rowView(item: FileUploadItem): RowView {
    const rowScope=createCleanupScope(),imageMode=mode==='images';
    const row=el('li',imageMode?'palm-ui-image-upload__tile':'palm-ui-file-upload__row');
    row.dataset.uploadId=item.id;
    const content=el('div',imageMode?'palm-ui-image-upload__media':'palm-ui-file-upload__attachment');
    const progress=el('span','palm-ui-file-upload__progress');progress.setAttribute('role','progressbar');progress.setAttribute('aria-valuemin','0');progress.setAttribute('aria-valuemax','100');
    const status=el('span');status.setAttribute('role','status');
    const size=el('span',imageMode?'palm-ui-image-upload__badge palm-ui-image-upload__size':'');
    const percent=el('span',imageMode?'palm-ui-image-upload__badge palm-ui-image-upload__percent':'');percent.setAttribute('aria-hidden','true');
    const remove=action('remove',imageMode?'palm-ui-image-upload__remove':'',imageMode);
    const retry=action('retry',imageMode?'palm-ui-image-upload__retry':'',imageMode);
    const cancel=action('cancel');
    if(imageMode){
      row.title=item.file.name;
      const fallback=el('span','palm-ui-image-upload__fallback');fallback.setAttribute('role','img');fallback.setAttribute('aria-label',item.file.name);fallback.append(icon('photo',24));
      const img=el('img');img.alt=item.file.name;img.hidden=true;
      let url:string|undefined;
      const revoke=()=>{const current=url;url=undefined;if(current!==undefined)view!.URL.revokeObjectURL(current);};
      rowScope.add(revoke);
      on(rowScope,img,'error',()=>{img.hidden=true;fallback.hidden=false;img.removeAttribute('src');revoke();});
      if(typeof view!.URL.createObjectURL==='function'&&isImage(item.file)){
        try{url=view!.URL.createObjectURL(item.file);img.src=url;img.hidden=false;fallback.hidden=true;}catch{revoke();}
      }
      content.append(img,fallback,progress,size,percent);
      row.append(content,status,remove,retry);
    }else{
      const fileIcon=el('span','palm-ui-file-upload__file-icon');fileIcon.setAttribute('aria-hidden','true');fileIcon.append(icon(item.file.type.startsWith('image/')?'photo':item.file.type.startsWith('audio/')?'audio':'clip'));
      const details=el('div','palm-ui-file-upload__details'),name=el('span','palm-ui-file-upload__filename');name.textContent=item.file.name;details.append(name,status);
      const meta=el('div','palm-ui-file-upload__meta palm-ui-file-upload__size');meta.append(size,percent);
      content.append(progress,fileIcon,details,meta,cancel,retry);
      const removeBox=el('div','palm-ui-file-upload__remove');removeBox.append(remove);row.append(content,removeBox);
    }
    function update(next:FileUploadItem){
      const loading=next.status==='uploading',failed=next.status==='error'||next.status==='cancelled';
      progress.hidden=!loading;progress.setAttribute('aria-label',fileLabel(labels.progress,next.file));
      progress.toggleAttribute('data-indeterminate',loading&&next.progress===null);
      if(next.progress===null){progress.removeAttribute('aria-valuenow');progress.style.removeProperty('--palm-ui-upload-progress');}
      else{progress.setAttribute('aria-valuenow',String(next.progress));progress.style.setProperty('--palm-ui-upload-progress',String(next.progress/100));}
      text(status,next.status==='queued'&&!options.upload?labels.selected:labels[next.status]);
      status.className=failed?(imageMode?'palm-ui-image-upload__status':'palm-ui-file-upload__meta'):'palm-ui-file-upload__sr-only';
      status.toggleAttribute('data-error',next.status==='error');
      text(size,sizeOf(next.file.size));
      percent.hidden=!loading||next.progress===null;text(percent,next.progress===null?'':Math.round(next.progress)+'%');
      for(const [kind,button] of [['remove',remove],['retry',retry],['cancel',cancel]] as const){
        button.disabled=Boolean(options.disabled);button.setAttribute('aria-label',fileLabel(labels[kind],next.file));
      }
      retry.hidden=!options.upload||!failed;
      cancel.hidden=mode!=='field'||!loading;
    }
    return {node:row,file:item.file,update,destroy(){rowScope.dispose();row.remove();}};
  }
  const rows=new Map<string,RowView>();
  const ordered: string[]=[];
  let renderedRejections:FileUploadQueueState['rejections']|undefined;
  let renderedLabels:Required<FileUploadLabels>|undefined;
  function activeElement():Element|null {
    const context=root.getRootNode() as Document|ShadowRoot;
    return context.activeElement??null;
  }
  function render(){
    if(disposed)return;
    const state=queue.getSnapshot(),locked=Boolean(options.disabled);
    const active=activeElement(),previousRow=active?.closest<HTMLElement>('[data-upload-id]'),previousId=previousRow?.dataset.uploadId;
    const oldIndex=previousId?ordered.indexOf(previousId):-1;
    const titleText=options.label??(mode==='images'?labels.imagesLabel:labels.label);
    const hintText=options.hint||(typeof options.maxFileSize==='number'&&Number.isFinite(options.maxFileSize)?labels.maxSize.replace('{size}',()=>sizeOf(options.maxFileSize!)):'');
    root.setAttribute('aria-label',titleText);
    input.disabled=locked;input.multiple=options.multiple??mode!=='field';input.accept=options.accept||(mode==='images'?imageAccept:'');
    picker.disabled=locked;picker.setAttribute('aria-label',mode==='images'?labels.addImages:labels.pick);
    text(title,titleText);text(prompt,labels.drop);text(hint,hintText);hint.hidden=!hintText;hintFooter.hidden=!hintText;
    const description=mode==='dropzone'?[prompt.id,hintText?hint.id:'']:mode==='field'?[hintText?hint.id:'',state.items.length?value.id:'']:[hintText?hint.id:''];
    const described=description.filter(Boolean).join(' ');
    if(described)picker.setAttribute('aria-describedby',described);else picker.removeAttribute('aria-describedby');
    if(mode==='images')picker.title=labels.addImages;
    field.className='palm-ui-field palm-ui-field--standard palm-ui-field-appearance--'+(options.appearance??'filled')+(options.size?' palm-ui-field-size--'+options.size:'');
    text(value,state.items.length>1?labels.fileCount.replace('{count}',String(state.items.length)):state.items[0]?.file.name??labels.pick);
    value.toggleAttribute('data-placeholder',!state.items.length);
    dropzone.toggleAttribute('data-disabled',locked);
    if(locked)dragDepth=0;
    dropzone.toggleAttribute('data-dragging',dragDepth>0);
    if(renderedRejections!==state.rejections||renderedLabels!==labels){
      rejectedList.replaceChildren(...state.rejections.map(rejection=>{
        const item=el('li'),name=el('span','palm-ui-file-upload__filename');name.textContent=rejection.file.name;
        item.append(name,doc.createTextNode(' · '+labels[rejection.reason]));return item;
      }));renderedRejections=state.rejections;renderedLabels=labels;
    }
    errors.hidden=!state.rejections.length;
    attachments.hidden=!state.items.length;
    text(attachmentTitle,labels.attachments);
    list.setAttribute('aria-label',mode==='images'?titleText:labels.attachments);
    const currentIds=new Set(state.items.map(item=>item.id));
    for(const [key,row] of rows)if(!currentIds.has(key)){row.destroy();rows.delete(key);}
    ordered.splice(0,ordered.length,...state.items.map(item=>item.id));
    state.items.forEach((item,index)=>{
      let row=rows.get(item.id);
      if(!row){row=rowView(item);rows.set(item.id,row);}
      row.update(item);
      const before=list.children[index]??null;
      if(before!==row.node)list.insertBefore(row.node,before);
    });
    text(uploadText,labels.upload);
    footer.hidden=!options.upload||!state.items.length||(options.autoUpload??mode!=='field');
    upload.disabled=locked;upload.setAttribute('aria-disabled',String(!state.canUpload||locked));
    // Preserve the focused action through row reorder; restore only when that action disappears.
    if(oldIndex>=0&&previousId&&active instanceof view!.HTMLElement&&(!active.isConnected||active.hidden||(active as HTMLButtonElement).disabled)){
      const now=activeElement();
      if(now===active||now===null||now===doc.body||now===doc.documentElement){
        const row=rows.get(previousId)??rows.get(ordered[Math.min(oldIndex,ordered.length-1)]??'');
        const target=row?.node.querySelector<HTMLButtonElement>('.palm-ui-file-upload__action:not([hidden]):not(:disabled)');
        (target??(!picker.disabled?picker:undefined))?.focus({preventScroll:true});
      }
    }
  }
  function pick(){if(!disposed&&!options.disabled&&input.isConnected)input.click();}
  function fileDrag(event:DragEvent){return Boolean(event.dataTransfer?.types.includes('Files')||event.dataTransfer?.files.length);}
  try{
    mounted.add(host);scope.add(()=>mounted.delete(host));scope.add(queue.destroy);
    host.append(root);scope.add(()=>root.remove());scope.add(()=>{for(const row of rows.values())row.destroy();rows.clear();});
    on(scope,picker,'click',pick);
    on(scope,input,'change',()=>{const files=Array.from(input.files??[]);input.value='';queue.add(files);});
    on(scope,upload,'click',()=>{if(queue.getSnapshot().canUpload)queue.uploadAll();});
    on(scope,list,'click',event=>{
      const target=event.target;
      if(!(target instanceof view!.Element))return;
      const button=target.closest<HTMLButtonElement>('button[data-action]');
      const row=button?.closest<HTMLElement>('[data-upload-id]'),id=row?.dataset.uploadId;
      if(!button||button.hidden||button.disabled||!row||!list.contains(row)||!id)return;
      if(button.dataset.action==='remove')queue.remove(id);
      else if(button.dataset.action==='cancel')queue.cancel(id);
      else if(button.dataset.action==='retry')queue.retry(id);
    });
    if(mode==='dropzone'){
      const resetDrag=()=>{dragDepth=0;dropzone.removeAttribute('data-dragging');};
      on(scope,dropzone,'dragenter',event=>{if(!fileDrag(event))return;event.preventDefault();if(!options.disabled){dragDepth++;dropzone.toggleAttribute('data-dragging',true);}});
      on(scope,dropzone,'dragover',event=>{if(!fileDrag(event))return;event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect=options.disabled?'none':'copy';});
      on(scope,dropzone,'dragleave',()=>{dragDepth=Math.max(0,dragDepth-1);dropzone.toggleAttribute('data-dragging',dragDepth>0);});
      on(scope,dropzone,'drop',event=>{if(!fileDrag(event))return;event.preventDefault();resetDrag();queue.add(Array.from(event.dataTransfer?.files??[]));});
      view.addEventListener('blur',resetDrag);scope.add(()=>view.removeEventListener('blur',resetDrag));
    }
    scope.add(queue.subscribe(render));render();
  }catch(error){scope.dispose();throw error;}
  return {
    input,getSnapshot:queue.getSnapshot,subscribe:queue.subscribe,pick,focus(opts){if(!disposed)picker.focus(opts);},
    add:queue.add,setFiles:queue.setFiles,enqueue:queue.enqueue,uploadAll:queue.uploadAll,remove:queue.remove,cancel:queue.cancel,retry:queue.retry,
    update(next){
      if(disposed)return;
      const previousLocale=options.locale;
      options={...options,...next};
      if(Object.hasOwn(next,'labels'))labels=resolveLabels();
      if(previousLocale!==options.locale)sizeOf=createFileSizeFormatter(options.locale);
      if(Object.hasOwn(next,'files'))queue.setFiles(next.files??[]);
      queue.configure(queueOptions());render();
    },
    destroy(){if(disposed)return;disposed=true;scope.dispose();},
  };
}
export function mountFileUpload(host:HTMLElement,options:NativeUploadOptions={}):NativeUploadBinding{return mountUpload(host,'field',options);}
export function mountFileDropzone(host:HTMLElement,options:NativeUploadOptions={}):NativeUploadBinding{return mountUpload(host,'dropzone',options);}
export function mountImageUpload(host:HTMLElement,options:NativeUploadOptions={}):NativeUploadBinding{return mountUpload(host,'images',options);}
