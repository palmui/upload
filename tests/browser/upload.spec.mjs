import {test,expect} from './coverage-fixture.mjs';
test.beforeEach(async({page})=>{await page.goto('/tests/browser/fixture.html');await expect(page.locator('body')).toHaveAttribute('data-ready','true');});
test('native upload field retains row identity, reports errors, cancels and retries',async({page})=>{
 const field=page.getByRole('group',{name:'Documents'}),picker=field.getByRole('button',{name:'Выбрать файлы'});
 await field.locator('input[type=file]').setInputFiles([{name:'ok.txt',mimeType:'text/plain',buffer:Buffer.from('ok')},{name:'bad.exe',mimeType:'application/octet-stream',buffer:Buffer.from('bad')}]);
 await expect(picker).toContainText('ok.txt');await expect(field.getByRole('alert')).toContainText('bad.exe');
 await field.getByRole('button',{name:'Загрузить',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.api.tasks.length)).toBe(1);
 const row=field.locator('[data-upload-id]'),original=await row.elementHandle();
 try{
 await page.evaluate(()=>window.api.tasks[0].ctx.onProgress(42));await expect(field.getByRole('progressbar')).toHaveAttribute('aria-valuenow','42');
 expect(await row.evaluate((node,initial)=>node===initial,original)).toBe(true);
 const cancel=field.getByRole('button',{name:'Отменить загрузку ok.txt'});await cancel.focus();await cancel.click();
 expect(await page.evaluate(()=>window.api.tasks[0].ctx.signal.aborted)).toBe(true);
 const retry=field.getByRole('button',{name:'Повторить загрузку ok.txt'});await expect(retry).toBeFocused();await retry.click();
 await expect.poll(()=>page.evaluate(()=>window.api.tasks.length)).toBe(2);
 await page.evaluate(async()=>{window.api.tasks[0].ctx.onProgress(77);window.api.tasks[0].resolve('stale');await new Promise(resolve=>setTimeout(resolve,0));});
 expect(await page.evaluate(()=>window.api.events)).toEqual([]);
 await expect(field.getByRole('progressbar')).toBeVisible();
 await expect(field.getByRole('progressbar')).not.toHaveAttribute('aria-valuenow');
 expect(await row.evaluate((node,initial)=>node===initial,original)).toBe(true);
 await page.evaluate(()=>window.api.tasks[1].resolve('fresh'));
 await expect.poll(()=>page.evaluate(()=>window.api.events)).toEqual([['ok.txt','fresh']]);
 await expect(field.getByRole('progressbar')).toHaveCount(0);
 await field.getByRole('button',{name:'Удалить файл ok.txt'}).click();await expect(picker).toBeFocused();
 await expect(field.locator('[data-upload-id]')).toHaveCount(0);
 expect(await original.evaluate(node=>node.isConnected)).toBe(false);
 }finally{await original.dispose();}
});
test('dropzone handles synthetic file drag, disabled state and abort-on-destroy',async({page})=>{
 const drop=page.getByRole('group',{name:'Drop files'}),zone=drop.locator('.palm-ui-file-upload__dropzone');
 const transfer=await page.evaluateHandle(()=>{const data=new DataTransfer();data.items.add(new File(['drop'],'drop.txt',{type:'text/plain'}));return data;});
 await zone.dispatchEvent('dragenter',{dataTransfer:transfer});await expect(zone).toHaveAttribute('data-dragging','');
 await zone.dispatchEvent('dragover',{dataTransfer:transfer});await zone.dispatchEvent('drop',{dataTransfer:transfer});
 await expect(zone).not.toHaveAttribute('data-dragging');await expect.poll(()=>page.evaluate(()=>window.api.tasks.length)).toBe(1);
 await page.evaluate(()=>window.api.drop.update({disabled:true}));
 const different=await page.evaluateHandle(()=>{const data=new DataTransfer();data.items.add(new File(['different'],'other.txt',{type:'text/plain'}));return data;});
 try{
  await zone.dispatchEvent('dragenter',{dataTransfer:different});await zone.dispatchEvent('drop',{dataTransfer:different});
  await expect(zone).not.toHaveAttribute('data-dragging');await expect(drop.locator('[data-upload-id]')).toHaveCount(1);
  expect(await page.evaluate(()=>({names:window.api.drop.getSnapshot().items.map(item=>item.file.name),tasks:window.api.tasks.length}))).toEqual({names:['drop.txt'],tasks:1});
  await page.evaluate(()=>window.api.drop.update({disabled:false}));
  await zone.dispatchEvent('dragenter',{dataTransfer:different});await zone.dispatchEvent('drop',{dataTransfer:different});
  await expect(drop.locator('[data-upload-id]')).toHaveCount(2);
  await expect.poll(()=>page.evaluate(()=>window.api.tasks.map(task=>task.file.name))).toEqual(['drop.txt','other.txt']);
 }finally{await different.dispose();}
 await page.evaluate(()=>{window.api.drop.destroy();window.api.drop.destroy();});
 expect(await page.evaluate(()=>window.api.tasks.map(task=>task.ctx.signal.aborted))).toEqual([true,true]);
 await expect(page.locator('#drop .palm-ui-file-upload')).toHaveCount(0);
 await transfer.dispose();
});
test('image previews own exactly one object URL per file and revoke on removal, error and destroy',async({page})=>{
 const pictures=page.locator('#images .palm-ui-file-upload'),input=pictures.locator('input[type=file]');
 // Independently encoded 2×3 RGBA PNG with valid chunk checksums.
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAFklEQVR4nGP8IJnyn4GBgYGJAQrgDAA7hgJy550NMQAAAABJRU5ErkJggg==','base64');
 await input.setInputFiles([{name:'one.png',mimeType:'image/png',buffer:png},{name:'bad.txt',mimeType:'text/plain',buffer:Buffer.from('bad')}]);
 await expect(pictures.getByRole('alert')).toContainText('bad.txt');
 await expect.poll(()=>page.evaluate(()=>window.api.created.length)).toBe(1);
 const row=pictures.locator('[data-upload-id]'),original=await row.elementHandle(),img=row.locator('img');
 try{
  await expect(img).toBeVisible();
  expect(await img.evaluate(async el=>{await el.decode();return [el.naturalWidth,el.naturalHeight]})).toEqual([2,3]);
  const firstUrl=await img.getAttribute('src');
  expect(await page.evaluate(()=>({created:window.api.created,revoked:window.api.revoked}))).toEqual({created:[firstUrl],revoked:[]});
  await page.evaluate(()=>window.api.images.update({label:'New pictures',locale:'en'}));
  expect(await row.evaluate((node,initial)=>node===initial,original)).toBe(true);
  await expect(img).toHaveAttribute('src',firstUrl);
  expect(await page.evaluate(()=>({created:window.api.created,revoked:window.api.revoked}))).toEqual({created:[firstUrl],revoked:[]});
  await page.evaluate(()=>window.api.images.remove(window.api.images.getSnapshot().items[0].id));
  expect(await original.evaluate(node=>node.isConnected)).toBe(false);
  await expect.poll(()=>page.evaluate(()=>window.api.revoked)).toEqual([firstUrl]);
 }finally{await original.dispose();}
 await input.setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('not an image')});
 await expect.poll(()=>page.evaluate(()=>window.api.revoked.length)).toBe(2);
 await expect(pictures).toHaveAttribute('aria-label','New pictures');
 const fallback=pictures.locator('.palm-ui-image-upload__fallback');
 await expect(fallback).toBeVisible();await expect(fallback).toHaveAttribute('aria-label','invalid.png');
 await expect(pictures.locator('img')).toBeHidden();
 expect(await page.evaluate(()=>window.api.revoked)).toEqual(await page.evaluate(()=>window.api.created.slice()));
 await input.setInputFiles({name:'two.png',mimeType:'image/png',buffer:png});
 await expect.poll(()=>page.evaluate(()=>window.api.created.length)).toBe(3);
 const second=pictures.locator('img:visible');await expect(second).toHaveCount(1);
 expect(await second.evaluate(async el=>{await el.decode();return [el.naturalWidth,el.naturalHeight]})).toEqual([2,3]);
 expect(await page.evaluate(()=>window.api.revoked)).toEqual(await page.evaluate(()=>window.api.created.slice(0,2)));
 await page.evaluate(()=>{window.api.images.destroy();window.api.images.destroy();});
 await expect(pictures).toHaveCount(0);
 expect(await page.evaluate(()=>window.api.revoked)).toEqual(await page.evaluate(()=>window.api.created.slice()));
});
test('controlled selection, duplicate mount guard, text safety and caller DOM preservation',async({page})=>{
 const result=await page.evaluate(()=>{
  const api=window.api,host=document.getElementById('field');
  const original=host.querySelector('#keep');
  let guarded=false;try{api.mountFileUpload(host)}catch(error){guarded=error.message==='Upload requires a connected, unbound host';}
  api.field.destroy();const proposals=[];
  const binding=api.mountFileUpload(host,{controlled:true,onChange:files=>proposals.push(files),multiple:true});
  const file=new File(['a'],'<img src=x onerror=alert(1)>',{type:'text/plain'});
  binding.add([file]);const before=binding.getSnapshot().items.length;binding.setFiles(proposals[0]);
  const rendered=host.querySelector('.palm-ui-file-upload__filename').textContent,imgs=host.querySelectorAll('img').length;
  binding.destroy();const again=api.mountFileUpload(host);again.destroy();
  return {guarded,before,rendered,imgs,sameKeep:host.querySelector('#keep')===original,keep:host.querySelector('#keep').textContent};
 });
 expect(result).toEqual({guarded:true,before:0,rendered:'<img src=x onerror=alert(1)>',imgs:0,sameKeep:true,keep:'Keep'});
});

test('native upload affordances share the exact decorative outline geometry',async({page})=>{
  const field=page.locator('#field .palm-ui-file-upload__field')
  const clip=field.locator('.palm-ui-file-upload__file-icon svg')
  await expect(clip).toHaveAttribute('aria-hidden','true')
  await expect(clip.locator('path')).toHaveAttribute('d',"M15 7l-6.5 6.5a1.5 1.5 0 0 0 3 3l6.5 -6.5a3 3 0 0 0 -6 -6l-6.5 6.5a4.5 4.5 0 0 0 9 9l6.5 -6.5")
  const upload=field.locator('svg').last()
  await expect(upload.locator('path')).toHaveCount(3)
  await expect(upload.locator('path').first()).toHaveAttribute('d',"M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2")
  const drop=page.locator('#drop .palm-ui-file-upload__drop-icon svg')
  await expect(drop).toHaveAttribute('width','20')
  expect(await drop.locator('path').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('d')))).toEqual(["M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2","M7 9l5 -5l5 5","M12 4l0 12"])
  const add=page.locator('#images .palm-ui-image-upload__add svg')
  await expect(add).toHaveAttribute('focusable','false')
  expect(await add.locator('path').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('d')))).toEqual(["M12 5l0 14","M5 12l14 0"])
})

test('progress only updates the changed row; presentation updates still reach every row',async({page})=>{
 const result=await page.evaluate(()=>{
  const {field,tasks}=window.api;
  field.add([new File(['a'],'one.txt',{type:'text/plain'}),new File(['b'],'two.txt',{type:'text/plain'})]);
  field.uploadAll();
  const [first,second]=document.querySelectorAll('#field [data-upload-id]');
  const observer=new MutationObserver(()=>{});
  observer.observe(second,{subtree:true,attributes:true,childList:true,characterData:true});
  tasks[0].ctx.onProgress(42);
  const untouched=observer.takeRecords().length;
  const progress=first.querySelector('[role=progressbar]').getAttribute('aria-valuenow');
  const current=()=>[...document.querySelectorAll('#field [data-upload-id]')];
  const retainedAfterProgress=current()[0]===first&&current()[1]===second;
  field.update({disabled:true,labels:{progress:'Loading {name}'}});
  const buttons=[...second.querySelectorAll('button')];
  const disabled=buttons.length>0&&buttons.every(button=>button.disabled);
  const label=second.querySelector('[role=progressbar]').getAttribute('aria-label');
  const retainedAfterUpdate=current()[0]===first&&current()[1]===second;
  const changed=observer.takeRecords().length>0;
  observer.disconnect();
  return {untouched,progress,disabled,label,retainedAfterProgress,retainedAfterUpdate,changed};
 });
 expect(result).toEqual({untouched:0,progress:'42',disabled:true,label:'Loading two.txt',retainedAfterProgress:true,retainedAfterUpdate:true,changed:true});
});
