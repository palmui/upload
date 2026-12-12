import {test, expect} from './coverage-fixture.mjs';

test.beforeEach(async ({page}) => {
  await page.goto('/tests/browser/fixture.html');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
});

test('native transport rejection exposes retry and preserves the original file and error', async ({page}) => {
  const actual = await page.evaluate(async () => {
    const host = document.body.appendChild(document.createElement('div'));
    const file = new File(['report'], 'report.txt', {type: 'text/plain'});
    const failure = new Error('transport rejected');
    const calls = [], errors = [], successes = [];
    const turn = () => new Promise(resolve => setTimeout(resolve, 0));
    const binding = window.api.mountFileUpload(host, {
      label: 'Report', upload(f, ctx) {return new Promise((resolve, reject) => calls.push({f, ctx, resolve, reject}));},
      onError(f, error) {errors.push({file: f === file, sameError: error === failure, status: binding.getSnapshot().items[0].status});},
      onSuccess(f, result) {successes.push({file: f === file, result});},
    });
    try {
      binding.add([file]);
      const initial = binding.getSnapshot().items[0];
      const row = host.querySelector('[data-upload-id]');
      const submit = [...host.querySelectorAll('button')].find(button => button.textContent === 'Загрузить');
      const progress = row.querySelector('[role=progressbar]');
      const status = row.querySelector('[role=status]');
      const retry = row.querySelector('button[data-action=retry]');
      const cancel = row.querySelector('button[data-action=cancel]');
      submit.click();
      calls[0].ctx.onProgress(42);
      const active = {value: progress.getAttribute('aria-valuenow'), hidden: progress.hidden, cancel: !cancel.hidden, retry: !retry.hidden};
      calls[0].reject(failure); await turn();
      const errorState = binding.getSnapshot();
      const rejected = {status: errorState.items[0].status, progress: errorState.items[0].progress, active: errorState.activeCount,
        row: host.querySelector('[data-upload-id]') === row, id: errorState.items[0].id === initial.id,
        text: status.textContent, error: status.hasAttribute('data-error'), progressHidden: progress.hidden,
        retry: !retry.hidden && !retry.disabled, cancelHidden: cancel.hidden, errors: [...errors]};
      calls[0].ctx.onProgress(88);
      const staleIgnored = binding.getSnapshot() === errorState;
      retry.click();
      const retried = {calls: calls.length, sameFile: calls[1].f === file, newSignal: calls[1].ctx.signal !== calls[0].ctx.signal,
        state: binding.getSnapshot().items[0].status, progress: progress.getAttribute('aria-valuenow'), row: host.querySelector('[data-upload-id]') === row};
      calls[1].resolve('success'); await turn();
      return {firstFile: calls[0].f === file, active, rejected, staleIgnored, retried, successes,
        final: {status: binding.getSnapshot().items[0].status, progress: binding.getSnapshot().items[0].progress, retryHidden: retry.hidden, error: status.hasAttribute('data-error'), row: host.querySelector('[data-upload-id]') === row}};
    } finally {binding.destroy(); host.remove();}
  });
  expect(actual).toEqual({firstFile:true,active:{value:'42',hidden:false,cancel:true,retry:false},rejected:{status:'error',progress:null,active:0,row:true,id:true,text:'Не удалось загрузить',error:true,progressHidden:true,retry:true,cancelHidden:true,errors:[{file:true,sameError:true,status:'error'}]},staleIgnored:true,retried:{calls:2,sameFile:true,newSignal:true,state:'uploading',progress:null,row:true},successes:[{file:true,result:'success'}],final:{status:'uploaded',progress:100,retryHidden:true,error:false,row:true}});
});

test('controlled dropzone retains model and transfer until the parent acknowledges removal', async ({page}) => {
  const actual = await page.evaluate(() => {
    const host = document.body.appendChild(document.createElement('div'));
    const file = new File(['data'], 'kept.txt', {type:'text/plain'});
    const proposals = [], calls = [];
    const binding = window.api.mountFileDropzone(host, {controlled:true, upload(f,ctx){return new Promise(() => calls.push({f,ctx}));},onChange(files){proposals.push(files);}});
    try {
      binding.add([file]);
      const offered = {proposals:proposals.length,file:proposals[0][0] === file,count:binding.getSnapshot().items.length,rows:host.querySelectorAll('[data-upload-id]').length,calls:calls.length};
      binding.setFiles(proposals[0]);
      const row = host.querySelector('[data-upload-id]');
      const adopted = {file:binding.getSnapshot().items[0].file === file,status:binding.getSnapshot().items[0].status,calls:calls.length,rows:host.querySelectorAll('[data-upload-id]').length};
      binding.enqueue([file]);
      row.querySelector('button[data-action=remove]').click();
      const declined = {proposals:proposals.map(files=>files.length),file:binding.getSnapshot().items[0]?.file===file,status:binding.getSnapshot().items[0]?.status??null,row:host.querySelector('[data-upload-id]')===row,aborted:calls[0].ctx.signal.aborted,calls:calls.length};
      binding.setFiles(proposals[1]);
      return {offered,adopted,declined,acknowledged:{count:binding.getSnapshot().items.length,rows:host.querySelectorAll('[data-upload-id]').length,aborted:calls[0].ctx.signal.aborted,oldConnected:row.isConnected,calls:calls.length,proposals:proposals.length}};
    } finally {binding.destroy();host.remove();}
  });
  expect(actual).toEqual({offered:{proposals:1,file:true,count:0,rows:0,calls:0},adopted:{file:true,status:'queued',calls:0,rows:1},declined:{proposals:[1,0],file:true,status:'uploading',row:true,aborted:false,calls:1},acknowledged:{count:0,rows:0,aborted:true,oldConnected:false,calls:1,proposals:2}});
});

test('synthetic file drag tracks nested entries and resets on blur, drop and disable', async ({page}) => {
  const actual = await page.evaluate(() => {
    const host=document.body.appendChild(document.createElement('div'));
    const file=new File(['a'],'drag.txt',{type:'text/plain'}), proposals=[];
    const binding=window.api.mountFileDropzone(host,{onChange:files=>proposals.push(files)});
    try {
      const zone=host.querySelector('.palm-ui-file-upload__dropzone');
      const child=zone.querySelector('button');
      const files=new DataTransfer();files.items.add(file);
      const text=new DataTransfer();text.setData('text/plain','not a file');
      const send=(type,target,transfer)=>{
        const event=new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:transfer});
        target.dispatchEvent(event);
        return {prevented:event.defaultPrevented,dragging:zone.hasAttribute('data-dragging')};
      };
      const nonFile=send('dragenter',zone,text);
      const nonFileDrop=send('drop',zone,text);
      const enter=send('dragenter',zone,files),nested=send('dragenter',child,files);
      const leaveChild=send('dragleave',child,files),leaveZone=send('dragleave',zone,files);
      send('dragenter',zone,files);
      window.dispatchEvent(new Event('blur'));
      const blur=zone.hasAttribute('data-dragging');
      send('dragenter',zone,files);binding.update({disabled:true});
      const disabled=zone.hasAttribute('data-dragging');
      const disabledDrop=send('drop',zone,files);
      const before=binding.getSnapshot().items.length;
      binding.update({disabled:false});send('dragenter',zone,files);
      const dropped=send('drop',zone,files);
      const snapshot=binding.getSnapshot();
      return {nonFile,nonFileDrop,enter,nested,leaveChild,leaveZone,blur,disabled,disabledDrop,before,dropped,selected:snapshot.items.length,metadata:snapshot.items.map(i=>[i.file.name,i.file.size,i.file.type]),proposals:proposals.map(files=>files.map(f=>f.name))};
    } finally {binding.destroy();host.remove();}
  });
  expect(actual).toEqual({nonFile:{prevented:false,dragging:false},nonFileDrop:{prevented:false,dragging:false},enter:{prevented:true,dragging:true},nested:{prevented:true,dragging:true},leaveChild:{prevented:false,dragging:true},leaveZone:{prevented:false,dragging:false},blur:false,disabled:false,disabledDrop:{prevented:true,dragging:false},before:0,dropped:{prevented:true,dragging:false},selected:1,metadata:[['drag.txt',1,'text/plain']],proposals:[['drag.txt']]});
});

test('presentation updates reach both retained rows and preserve their active progress', async ({page}) => {
  const actual = await page.evaluate(() => {
    const host=document.body.appendChild(document.createElement('div'));
    const files=['one.txt','two.txt'].map(name=>new File(['data'],name,{type:'text/plain'}));
    const calls=[];
    const binding=window.api.mountFileUpload(host,{files,multiple:true,upload(f,ctx){return new Promise(()=>calls.push({f,ctx}));}});
    let observer;
    try {
      binding.uploadAll();
      const rows=[...host.querySelectorAll('[data-upload-id]')];
      const read=()=>rows.map(row=>({progress:row.querySelector('[role=progressbar]').getAttribute('aria-valuenow'),label:row.querySelector('[role=progressbar]').getAttribute('aria-label'),disabled:[...row.querySelectorAll('button')].every(button=>button.disabled)}));
      observer=new MutationObserver(()=>{});observer.observe(rows[1],{subtree:true,attributes:true,childList:true,characterData:true});
      calls[0].ctx.onProgress(42);
      const unchanged=observer.takeRecords().length;
      calls[1].ctx.onProgress(17);observer.takeRecords();
      const before=read();
      binding.update({disabled:true,labels:{progress:'Loading {name}'}});
      const after=read();
      return {unchanged,before,after,retained:[...host.querySelectorAll('[data-upload-id]')].every((row,i)=>row===rows[i]),active:binding.getSnapshot().activeCount,calls:calls.length,aborted:calls.map(call=>call.ctx.signal.aborted)};
    } finally {observer?.disconnect();binding.destroy();host.remove();}
  });
  expect(actual).toEqual({unchanged:0,before:[{progress:'42',label:'Загрузка файла one.txt',disabled:false},{progress:'17',label:'Загрузка файла two.txt',disabled:false}],after:[{progress:'42',label:'Loading one.txt',disabled:true},{progress:'17',label:'Loading two.txt',disabled:true}],retained:true,active:2,calls:2,aborted:[false,false]});
});
