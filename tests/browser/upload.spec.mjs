import {test,expect} from '@playwright/test';
test.beforeEach(async({page})=>{await page.goto('/tests/browser/fixture.html');await expect(page.locator('body')).toHaveAttribute('data-ready','true');});
test('native upload field retains row identity, reports errors, cancels and retries',async({page})=>{
 const field=page.getByRole('group',{name:'Documents'}),picker=field.getByRole('button',{name:'Выбрать файлы'});
 await field.locator('input[type=file]').setInputFiles([{name:'ok.txt',mimeType:'text/plain',buffer:Buffer.from('ok')},{name:'bad.exe',mimeType:'application/octet-stream',buffer:Buffer.from('bad')}]);
 await expect(picker).toContainText('ok.txt');await expect(field.getByRole('alert')).toContainText('bad.exe');
 await field.getByRole('button',{name:'Загрузить',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.api.tasks.length)).toBe(1);
 const row=field.locator('[data-upload-id]');await row.evaluate(el=>el.dataset.identity='stable');
 await page.evaluate(()=>window.api.tasks[0].ctx.onProgress(42));await expect(field.getByRole('progressbar')).toHaveAttribute('aria-valuenow','42');
 await expect(row).toHaveAttribute('data-identity','stable');
 const cancel=field.getByRole('button',{name:'Отменить загрузку ok.txt'});await cancel.focus();await cancel.click();
 expect(await page.evaluate(()=>window.api.tasks[0].ctx.signal.aborted)).toBe(true);
 const retry=field.getByRole('button',{name:'Повторить загрузку ok.txt'});await expect(retry).toBeFocused();await retry.click();
 await expect.poll(()=>page.evaluate(()=>window.api.tasks.length)).toBe(2);
 await page.evaluate(()=>{window.api.tasks[0].resolve('stale');window.api.tasks[1].resolve('fresh')});
 await expect.poll(()=>page.evaluate(()=>window.api.events)).toEqual([['ok.txt','fresh']]);
 await expect(field.getByRole('progressbar')).toHaveCount(0);
 await field.getByRole('button',{name:'Удалить файл ok.txt'}).click();await expect(picker).toBeFocused();
 await expect(field.locator('[data-upload-id]')).toHaveCount(0);
});
test('dropzone handles actual file drag, disabled state and abort-on-destroy',async({page})=>{
 const drop=page.getByRole('group',{name:'Drop files'}),zone=drop.locator('.palm-ui-file-upload__dropzone');
 const transfer=await page.evaluateHandle(()=>{const data=new DataTransfer();data.items.add(new File(['drop'],'drop.txt',{type:'text/plain'}));return data;});
 await zone.dispatchEvent('dragenter',{dataTransfer:transfer});await expect(zone).toHaveAttribute('data-dragging','');
 await zone.dispatchEvent('dragover',{dataTransfer:transfer});await zone.dispatchEvent('drop',{dataTransfer:transfer});
 await expect(zone).not.toHaveAttribute('data-dragging');await expect.poll(()=>page.evaluate(()=>window.api.tasks.length)).toBe(1);
 await page.evaluate(()=>window.api.drop.update({disabled:true}));
 await zone.dispatchEvent('dragenter',{dataTransfer:transfer});await zone.dispatchEvent('drop',{dataTransfer:transfer});
 await expect(zone).not.toHaveAttribute('data-dragging');await expect(drop.locator('[data-upload-id]')).toHaveCount(1);
 await page.evaluate(()=>{window.api.drop.destroy();window.api.drop.destroy();});
 expect(await page.evaluate(()=>window.api.tasks[0].ctx.signal.aborted)).toBe(true);
 await expect(page.locator('#drop .palm-ui-file-upload')).toHaveCount(0);
 await transfer.dispose();
});
test('image previews own exactly one object URL per file and revoke on removal, error and destroy',async({page})=>{
 const pictures=page.getByRole('group',{name:'Pictures'}),input=pictures.locator('input[type=file]');
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP0YAAAAASUVORK5CYII=','base64');
 await input.setInputFiles([{name:'one.png',mimeType:'image/png',buffer:png},{name:'bad.txt',mimeType:'text/plain',buffer:Buffer.from('bad')}]);
 await expect(pictures.getByRole('alert')).toContainText('bad.txt');
 await expect.poll(()=>page.evaluate(()=>window.api.created.length)).toBe(1);
 const row=pictures.locator('[data-upload-id]');await row.evaluate(el=>el.dataset.identity='stable');
 await page.evaluate(()=>window.api.images.update({label:'New pictures',locale:'en'}));
 await expect(row).toHaveAttribute('data-identity','stable');expect(await page.evaluate(()=>window.api.created.length)).toBe(1);
 await page.evaluate(()=>window.api.images.remove(window.api.images.getSnapshot().items[0].id));
 await expect.poll(()=>page.evaluate(()=>window.api.revoked.length)).toBe(1);
 await input.setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('not an image')});
 await expect.poll(()=>page.evaluate(()=>window.api.revoked.length)).toBe(2);
 await expect(pictures).toHaveCount(0);
 await expect(page.getByRole('group',{name:'New pictures'}).getByRole('img',{name:'invalid.png'})).toBeVisible();
 await page.evaluate(()=>window.api.images.destroy());
 expect(await page.evaluate(()=>new Set(window.api.revoked).size)).toBe(2);
});
test('controlled selection, duplicate mount guard, text safety and caller DOM preservation',async({page})=>{
 const result=await page.evaluate(()=>{
  const api=window.api,host=document.getElementById('field');
  let guarded=false;try{api.mountFileUpload(host)}catch{guarded=true;}
  api.field.destroy();const proposals=[];
  const binding=api.mountFileUpload(host,{controlled:true,onChange:files=>proposals.push(files),multiple:true});
  const file=new File(['a'],'<img src=x onerror=alert(1)>',{type:'text/plain'});
  binding.add([file]);const before=binding.getSnapshot().items.length;binding.setFiles(proposals[0]);
  const rendered=host.querySelector('.palm-ui-file-upload__filename').textContent,imgs=host.querySelectorAll('img').length;
  binding.destroy();const again=api.mountFileUpload(host);again.destroy();
  return {guarded,before,rendered,imgs,keep:host.querySelector('#keep').textContent};
 });
 expect(result).toEqual({guarded:true,before:0,rendered:'<img src=x onerror=alert(1)>',imgs:0,keep:'Keep'});
});
