import {test,expect} from './coverage-fixture.mjs';
import {nativeBlurCount} from './native-blur.mjs';

test.beforeEach(async({page})=>{
 await page.goto('/tests/browser/fixture.html');
 await expect(page.locator('body')).toHaveAttribute('data-ready','true');
});

test("latest model survives blur-triggered update",async({page})=>{
 const nativeBlur=await nativeBlurCount(page,'remove');
 const result=await page.evaluate(async()=>{
 const host=document.body.appendChild(document.createElement('div')), {mountFileUpload}=window.api;
 const a=new File(['a'],'a.txt'), b=new File(['b'],'b.txt'), c=new File(['c'],'c.txt'), d=new File(['d'],'d.txt');
 const errors=[], binding=mountFileUpload(host,{files:[a,b],multiple:true,onObserverError:e=>errors.push(String(e))});
 const rows=()=>[...host.querySelectorAll('[data-upload-id]')].map(r=>r.querySelector('.palm-ui-file-upload__filename').textContent);
 try{
  const button=host.querySelector('[data-upload-id] button[data-action="remove"]'); button.focus(); if(document.activeElement!==button)throw new Error("Focus precondition failed"); let blurred=0;
  button.addEventListener('blur',()=>{blurred++;binding.update({files:[d],label:'Final'});},{once:true});
  binding.update({files:[b,c],label:'Intermediate'});
  return {blurred,model:binding.getSnapshot().items.map(i=>i.file.name),rows:rows(),label:host.querySelector('[role=group]').getAttribute('aria-label'),errors};
 }finally{binding.destroy();host.remove();}
});
 expect(result).toEqual(nativeBlur ? {"blurred": 1, "model": ["d.txt"], "rows": ["d.txt"], "label": "Final", "errors": []} : {"blurred": 0, "model": ["b.txt", "c.txt"], "rows": ["b.txt", "c.txt"], "label": "Intermediate", "errors": []});
});

test("latest presentation survives blur-triggered update",async({page})=>{
 const nativeBlur=await nativeBlurCount(page,'remove');
 const result=await page.evaluate(async()=>{
 const host=document.body.appendChild(document.createElement('div')), {mountFileUpload}=window.api;
 const a=new File(['a'],'a.txt'), b=new File(['b'],'b.txt');const errors=[];
 const binding=mountFileUpload(host,{files:[a,b],multiple:true,onObserverError:e=>errors.push(String(e))});
 try{
 const button=host.querySelector('[data-upload-id] button[data-action="remove"]');button.focus(); if(document.activeElement!==button)throw new Error("Focus precondition failed");let blurred=0;
 button.addEventListener('blur',()=>{blurred++;binding.update({label:'Final',disabled:true,labels:{remove:'Delete {name}'}});},{once:true});
 binding.update({files:[b],label:'Intermediate'});
 const row=host.querySelector('[data-upload-id]'),remove=row.querySelector('button[data-action="remove"]');
 return {blurred,rows:host.querySelectorAll('[data-upload-id]').length,model:binding.getSnapshot().items.map(i=>i.file.name),label:host.querySelector('[role=group]').getAttribute('aria-label'),remove:remove.getAttribute('aria-label'),disabled:remove.disabled,pickerDisabled:host.querySelector('[data-upload-picker]').disabled,errors};
 }finally{binding.destroy();host.remove();}
});
 expect(result).toEqual(nativeBlur ? {"blurred": 1, "rows": 1, "model": ["b.txt"], "label": "Final", "remove": "Delete b.txt", "disabled": true, "pickerDisabled": true, "errors": []} : {"blurred": 0, "rows": 1, "model": ["b.txt"], "label": "Intermediate", "remove": "Удалить файл b.txt", "disabled": false, "pickerDisabled": false, "errors": []});
});

test("latest reorder survives blur-triggered update",async({page})=>{
 const nativeBlur=await nativeBlurCount(page,'move');
 const result=await page.evaluate(async()=>{
 const host=document.body.appendChild(document.createElement('div')), {mountFileUpload}=window.api;
 const a=new File(['a'],'a.txt'),b=new File(['b'],'b.txt'),c=new File(['c'],'c.txt');const errors=[];
 const binding=mountFileUpload(host,{files:[a,b],multiple:true,onObserverError:e=>errors.push(String(e))});
 try{
 const initialRows=[...host.querySelectorAll('[data-upload-id]')];const button=initialRows[1].querySelector('button[data-action="remove"]');button.focus(); if(document.activeElement!==button)throw new Error("Focus precondition failed");let blurred=0;
 button.addEventListener('blur',()=>{blurred++;binding.update({files:[a,c],label:'Final'});},{once:true});
 binding.update({files:[b,a],label:'Intermediate'});
 const rows=[...host.querySelectorAll('[data-upload-id]')];
 return {blurred,model:binding.getSnapshot().items.map(i=>i.file.name),rows:rows.map(r=>r.querySelector('.palm-ui-file-upload__filename').textContent),label:host.querySelector('[role=group]').getAttribute('aria-label'),retained:rows.includes(initialRows[0]),errors};
 }finally{binding.destroy();host.remove();}
});
 expect(result).toEqual(nativeBlur ? {"blurred": 1, "model": ["a.txt", "c.txt"], "rows": ["a.txt", "c.txt"], "label": "Final", "retained": true, "errors": []} : {"blurred": 0, "model": ["b.txt", "a.txt"], "rows": ["b.txt", "a.txt"], "label": "Intermediate", "retained": true, "errors": []});
});

test("reentrant image reorder retains preview ownership and final model",async({page})=>{
 const nativeBlur=await nativeBlurCount(page,'move');
 const result=await page.evaluate(async()=>{
const {mountImageUpload}=window.api,host=document.body.appendChild(document.createElement('div'));
const create=URL.createObjectURL,revoke=URL.revokeObjectURL,created=[],revoked=[];
URL.createObjectURL=function(file){const url=create.call(URL,file);created.push([file.name,url]);return url;};URL.revokeObjectURL=function(url){revoked.push(url);revoke.call(URL,url);};
const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAFklEQVR4nGP8IJnyn4GBgYGJAQrgDAA7hgJy550NMQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
const a=new File([bytes],'a.png',{type:'image/png'}),b=new File([bytes],'b.png',{type:'image/png'}),c=new File([bytes],'c.png',{type:'image/png'}),errors=[];
const binding=mountImageUpload(host,{files:[a,b],autoUpload:false,onObserverError:e=>errors.push(String(e))});
try{
 await Promise.all([...host.querySelectorAll('img')].map(img=>img.decode()));
 const original=host.querySelector('img[alt="a.png"]');const row=host.querySelector('button[aria-label="Удалить файл b.png"]');row.focus(); if(document.activeElement!==row)throw new Error("Focus precondition failed");let blurred=0;
 row.addEventListener('blur',()=>{blurred++;binding.update({files:[a,c],label:'Final'});},{once:true});
 binding.update({files:[b,a],label:'Intermediate'});
 const imgs=[...host.querySelectorAll('img')];await Promise.all(imgs.map(img=>img.decode()));
 const result={blurred,model:binding.getSnapshot().items.map(i=>i.file.name),rows:imgs.map(i=>i.alt),retained:imgs.includes(original),created:created.map(x=>x[0]),before:created.map(x=>revoked.filter(url=>url===x[1]).length),errors};
 binding.destroy();return {...result,after:created.map(x=>revoked.filter(url=>url===x[1]).length),rootGone:!host.querySelector('.palm-ui-file-upload')};
}finally{binding.destroy();for(const [,url] of created)if(!revoked.includes(url))revoke.call(URL,url);URL.createObjectURL=create;URL.revokeObjectURL=revoke;host.remove();}
});
 expect(result).toEqual(nativeBlur ? {"blurred": 1, "model": ["a.png", "c.png"], "rows": ["a.png", "c.png"], "retained": true, "created": ["a.png", "b.png", "c.png"], "before": [0, 1, 0], "errors": [], "after": [1, 1, 1], "rootGone": true} : {"blurred": 0, "model": ["b.png", "a.png"], "rows": ["b.png", "a.png"], "retained": true, "created": ["a.png", "b.png"], "before": [0, 0], "errors": [], "after": [1, 1], "rootGone": true});
});
