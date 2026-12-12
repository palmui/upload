import {test,expect} from './coverage-fixture.mjs';

test.beforeEach(async({page})=>{
 await page.goto('/tests/browser/fixture.html');
 await expect(page.locator('body')).toHaveAttribute('data-ready','true');
});

test('native focus recovery can synchronously replace the upload model',async({page})=>{
 const result=await page.evaluate(()=>{
  const {mountFileUpload}=window.api,host=document.body.appendChild(document.createElement('div'));
  const a=new File(['a'],'a.txt'),b=new File(['b'],'b.txt'),c=new File(['c'],'c.txt'),errors=[];
  const binding=mountFileUpload(host,{files:[a,b],multiple:true,onObserverError:e=>errors.push(String(e))});
  try{
   const first=host.querySelector('button[aria-label="Удалить файл a.txt"]');
   const second=host.querySelector('button[aria-label="Удалить файл b.txt"]');
   first.focus();const focused=document.activeElement===first;
   let recovered=0;
   second.addEventListener('focus',()=>{recovered++;binding.update({files:[c,b],label:'Final'});},{once:true});
   binding.remove(binding.getSnapshot().items[0].id);
   return {focused,recovered,model:binding.getSnapshot().items.map(i=>i.file.name),rows:[...host.querySelectorAll('.palm-ui-file-upload__filename')].map(x=>x.textContent),label:host.querySelector('[role=group]').getAttribute('aria-label'),retained:host.querySelector('button[aria-label="Удалить файл b.txt"]')===second,focus:document.activeElement===second,errors};
  }finally{binding.destroy();host.remove();}
 });
 expect(result).toEqual({focused:true,recovered:1,model:['c.txt','b.txt'],rows:['c.txt','b.txt'],label:'Final',retained:true,focus:true,errors:[]});
});

test('native focus recovery can synchronously destroy an image upload',async({page})=>{
 const result=await page.evaluate(async()=>{
  const {mountImageUpload}=window.api,host=document.body.appendChild(document.createElement('div')),keep=host.appendChild(document.createElement('span'));
  const create=URL.createObjectURL,revoke=URL.revokeObjectURL,created=[],revoked=[],errors=[];
  URL.createObjectURL=function(file){const url=create.call(URL,file);created.push(url);return url;};
  URL.revokeObjectURL=function(url){revoked.push(url);revoke.call(URL,url);};
  const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAFklEQVR4nGP8IJnyn4GBgYGJAQrgDAA7hgJy550NMQAAAABJRU5ErkJggg=='),c=>c.charCodeAt(0));
  const a=new File([bytes],'a.png',{type:'image/png'}),b=new File([bytes],'b.png',{type:'image/png'});
  const binding=mountImageUpload(host,{files:[a,b],autoUpload:false,onObserverError:e=>errors.push(String(e))});
  try{
   await Promise.all([...host.querySelectorAll('img')].map(img=>img.decode()));
   const root=host.querySelector('.palm-ui-file-upload');
   const first=host.querySelector('button[aria-label="Удалить файл a.png"]'),second=host.querySelector('button[aria-label="Удалить файл b.png"]');
   first.focus();const focused=document.activeElement===first;let recovered=0;
   second.addEventListener('focus',()=>{recovered++;binding.destroy();},{once:true});
   binding.remove(binding.getSnapshot().items[0].id);
   const outcome={focused,recovered,created:created.length,revoked:created.map(url=>revoked.filter(x=>x===url).length),rows:root.querySelectorAll('[data-upload-id]').length,rootGone:!root.isConnected,kept:host.contains(keep),errors};
   const next=mountImageUpload(host,{autoUpload:false});next.destroy();
   return outcome;
  }finally{binding.destroy();for(const url of created)if(!revoked.includes(url))revoke.call(URL,url);URL.createObjectURL=create;URL.revokeObjectURL=revoke;host.remove();}
 });
 expect(result).toEqual({focused:true,recovered:1,created:2,revoked:[1,1],rows:0,rootGone:true,kept:true,errors:[]});
});
