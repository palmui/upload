import {test,expect} from './coverage-fixture.mjs';

test.beforeEach(async({page})=>{
 await page.goto('/tests/browser/fixture.html');
 await expect(page.locator('body')).toHaveAttribute('data-ready','true');
});

test("Updating presentation from onChange does not suppress automatic upload",async({page})=>{
 const actual=await page.evaluate(async()=>{
 const api=await import('/dist/index.js');
 const host=document.createElement('div'), calls=[], changes=[];
 const file=new File(['a'],'one.txt',{type:'text/plain'});
 document.body.append(host);
 const binding=api.mountFileUpload(host,{autoUpload:true,upload:f=>{calls.push(f.name);return new Promise(()=>{});},onChange(files){changes.push(files.map(f=>f.name));binding.update({label:'Updated attachments',locale:'en-US'});}});
 try {
  const result=binding.add([file]);
  return {accepted:result.accepted.map(f=>f.name),changes,calls,items:binding.getSnapshot().items.map(i=>[i.file.name,i.status,i.progress]),label:host.querySelector('[role=group]').getAttribute('aria-label')};
 } finally {binding.destroy();host.remove();}
 });
 expect(actual).toEqual({"accepted": ["one.txt"], "changes": [["one.txt"]], "calls": ["one.txt"], "items": [["one.txt", "uploading", null]], "label": "Updated attachments"});
});

test("Updating presentation from onReject preserves valid additions",async({page})=>{
 const actual=await page.evaluate(async()=>{
 const api=await import('/dist/index.js');
 const host=document.createElement('div'), calls=[],changes=[],rejects=[];
 document.body.append(host);
 const binding=api.mountFileDropzone(host,{accept:'text/plain',upload:f=>{calls.push(f.name);return new Promise(()=>{});},onChange(files){changes.push(files.map(f=>f.name));},onReject(rejections){rejects.push(rejections.map(r=>[r.file.name,r.reason]));binding.update({label:'New dropzone'});}});
 try {
  const result=binding.add([new File(['a'],'one.txt',{type:'text/plain'}),new File(['b'],'bad.bin',{type:'application/octet-stream'})]);
  return {accepted:result.accepted.map(f=>f.name),changes,rejects,calls,items:binding.getSnapshot().items.map(i=>[i.file.name,i.status]),label:host.querySelector('[role=group]').getAttribute('aria-label')};
 } finally {binding.destroy();host.remove();}
 });
 expect(actual).toEqual({"accepted": ["one.txt"], "changes": [["one.txt"]], "rejects": [[["bad.bin", "type"]]], "calls": ["one.txt"], "items": [["one.txt", "uploading"]], "label": "New dropzone"});
});

test("Image validation keeps original predicate for in-flight batch but rejects stale adoption",async({page})=>{
 const actual=await page.evaluate(async()=>{
 const api=await import('/dist/index.js');
 const host=document.createElement('div'), calls=[],changes=[],seen=[];let first=true;
 const a=new File(['a'],'one.png',{type:'image/png'}),b=new File(['b'],'two.png',{type:'image/png'});
 document.body.append(host);
 const binding=api.mountImageUpload(host,{upload:f=>{calls.push(f.name);return new Promise(()=>{});},onChange(files){changes.push(files.map(f=>f.name));},allow(file){seen.push(file.name);if(first){first=false;binding.update({allow:()=>false});}return true;}});
 try {
  const result=binding.add([a,b]);
  const before=binding.getSnapshot().items.length;
  const next=binding.add([a]);
  return {accepted:result.accepted.map(f=>f.name),rejected:result.rejected.map(r=>[r.file.name,r.reason]),before,seen,changes,calls,next:next.rejected.map(r=>[r.file.name,r.reason]),after:binding.getSnapshot().items.length};
 } finally {binding.destroy();host.remove();}
 });
 expect(actual).toEqual({"accepted": ["one.png", "two.png"], "rejected": [], "before": 0, "seen": ["one.png", "two.png"], "changes": [], "calls": [], "next": [["one.png", "type"]], "after": 0});
});

test("Image presentation update preserves automatic upload and non-image rejection",async({page})=>{
 const actual=await page.evaluate(async()=>{
 const api=await import('/dist/index.js');
 const host=document.createElement('div'),calls=[],changes=[];
 document.body.append(host);
 const binding=api.mountImageUpload(host,{upload:f=>{calls.push(f.name);return new Promise(()=>{});},onChange(files){changes.push(files.map(f=>f.name));binding.update({locale:'en-US',label:'New images'});}});
 try {
  const result=binding.add([new File(['a'],'one.png',{type:'image/png'}),new File(['b'],'bad.txt',{type:'text/plain'})]);
  return {accepted:result.accepted.map(f=>f.name),rejected:result.rejected.map(r=>[r.file.name,r.reason]),calls,changes,items:binding.getSnapshot().items.map(i=>[i.file.name,i.status]),label:host.querySelector('[role=group]').getAttribute('aria-label')};
 } finally {binding.destroy();host.remove();}
 });
 expect(actual).toEqual({"accepted": ["one.png"], "rejected": [["bad.txt", "type"]], "calls": ["one.png"], "changes": [["one.png"]], "items": [["one.png", "uploading"]], "label": "New images"});
});

test("A genuine change of validation policy still supersedes accepted additions",async({page})=>{
 const actual=await page.evaluate(async()=>{
 const api=await import('/dist/index.js');
 const host=document.createElement('div'),calls=[],changes=[];
 document.body.append(host);
 const binding=api.mountFileDropzone(host,{accept:'text/plain',upload:f=>{calls.push(f.name);return new Promise(()=>{});},onChange(files){changes.push(files.map(f=>f.name));},onReject(){binding.update({allow:()=>false});}});
 try {
  const result=binding.add([new File(['a'],'one.txt',{type:'text/plain'}),new File(['b'],'bad.bin',{type:'application/octet-stream'})]);
  return {accepted:result.accepted.map(f=>f.name),changes,calls,count:binding.getSnapshot().items.length};
 } finally {binding.destroy();host.remove();}
 });
 expect(actual).toEqual({"accepted": ["one.txt"], "changes": [], "calls": [], "count": 0});
});
