import {test, expect} from './coverage-fixture.mjs';

test.beforeEach(async ({page}) => {
  await page.goto('/tests/browser/fixture.html');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
});

// The current ID format is used only to arrange a collision with the next
// candidate; the oracle is uniqueness and resolution, not the chosen number.
for (const [scope, suffix] of [['document','pick'],['document','hint'],['document','value'],['document','drop'],['shadow','drop']]) {
  test('native identifiers avoid '+suffix+' collisions in '+scope, async ({page}) => {
    const actual=await page.evaluate(({scope,suffix})=>{
      const container=document.body.appendChild(document.createElement('div'));
      const tree=scope==='shadow'?container.attachShadow({mode:'open'}):container;
      const first=tree.appendChild(document.createElement('div'));
      const second=tree.appendChild(document.createElement('div'));
      const a=window.api.mountFileUpload(first,{hint:'First hint'});
      let b;
      try {
        const initial=first.querySelector('[data-upload-picker]');
        const match=/^(.*?)(\d+)-pick$/.exec(initial.id);
        if(!match) throw new Error('Collision fixture requires the current candidate ID format');
        const reserved=tree.insertBefore(document.createElement('span'),second);
        reserved.id=match[1]+(Number(match[2])+1)+'-'+suffix;
        reserved.textContent='Caller reserved';
        b=suffix==='drop'?window.api.mountFileDropzone(second,{hint:'Second hint'}):window.api.mountFileUpload(second,{hint:'Second hint'});
        const picker=second.querySelector('[data-upload-picker]');
        const ids=[...tree.querySelectorAll('[id]')].map(node=>node.id);
        const refs=picker.getAttribute('aria-describedby').split(' ');
        const root=picker.getRootNode();
        const targets=refs.map(id=>root.getElementById(id));
        return {unique:new Set(ids).size===ids.length,distinct:initial.id!==picker.id,owned:targets.every(node=>node && second.contains(node)),callerPreserved:reserved.textContent==='Caller reserved',description:targets.map(node=>node?.textContent??null)};
      } finally {b?.destroy();a.destroy();container.remove();}
    },{scope,suffix});
    expect(actual).toEqual({unique:true,distinct:true,owned:true,callerPreserved:true,description:suffix==='drop'?['Перетащите или выберите файлы','Second hint']:['Second hint']});
  });
}

for (const mode of ['field','dropzone','images']) {
  test('picker description and label relationships track selection and hint: '+mode,async ({page})=>{
    const actual=await page.evaluate(mode=>{
      const host=document.body.appendChild(document.createElement('div'));
      const factory={field:window.api.mountFileUpload,dropzone:window.api.mountFileDropzone,images:window.api.mountImageUpload}[mode];
      const binding=factory(host,{label:'Evidence',multiple:true,hint:'Original hint',autoUpload:false});
      const picker=host.querySelector('[data-upload-picker]');
      const file1=new File(['a'],'one.png',{type:'image/png'}),file2=new File(['b'],'two.png',{type:'image/png'});
      const read=()=>{
        const ids=(picker.getAttribute('aria-describedby')??'').split(' ').filter(Boolean);
        return {name:picker.getAttribute('aria-label'),description:ids.map(id=>document.getElementById(id)?.textContent??null),owned:ids.every(id=>host.contains(document.getElementById(id))),hasDescription:picker.hasAttribute('aria-describedby'),group:host.querySelector('[role=group]').getAttribute('aria-label')};
      };
      try {
        const label=host.querySelector('label');
        const association=mode==='field'?label?.control===picker && label.textContent==='Evidence':label===null;
        const initial=read(); binding.add([file1]); const one=read(); binding.add([file2]);const two=read();
        binding.update({hint:'Updated hint',label:'Updated group',labels:{pick:'Choose',addImages:'Add images',drop:'Drop or browse',fileCount:'Files: {count}'}}); const updated=read();
        binding.setFiles([]);binding.update({hint:undefined});const cleared=read();
        return {association,initial,one,two,updated,cleared,retained:host.querySelector('[data-upload-picker]')===picker};
      } finally {binding.destroy();host.remove();}
    },mode);
    const name=mode==='images'?'Добавить изображения':'Выбрать файлы';
    const desc=(hint,value,prompt='Перетащите или выберите файлы')=>[...(mode==='dropzone'?[prompt]:[]),...(hint?[hint]:[]),...(mode==='field'&&value?[value]:[])];
    const state=(name,description,group)=>({name,description,owned:true,hasDescription:description.length>0,group});
    expect(actual).toEqual({association:true,initial:state(name,desc('Original hint'),'Evidence'),one:state(name,desc('Original hint','one.png'),'Evidence'),two:state(name,desc('Original hint','Выбрано файлов: 2'),'Evidence'),updated:state(mode==='images'?'Add images':'Choose',desc('Updated hint','Files: 2','Drop or browse'),'Updated group'),cleared:state(mode==='images'?'Add images':'Choose',desc('','','Drop or browse'),'Updated group'),retained:true});
  });
}

test('locale and limit hint updates preserve selected file and row',async ({page})=>{
  const actual=await page.evaluate(()=>{
    const host=document.body.appendChild(document.createElement('div'));
    const file=new File([new Uint8Array(1536)],'size.txt',{type:'text/plain'});
    const binding=window.api.mountFileUpload(host,{files:[file],locale:'en-US',maxFileSize:3072});
    const row=host.querySelector('[data-upload-id]');
    const hint=host.querySelector('.palm-ui-field__hint');
    const read=()=>({hint:hint.textContent,hintHidden:hint.hidden,footerHidden:hint.parentElement.hidden,size:row.querySelector('.palm-ui-file-upload__size').textContent});
    try {
      const en=read();binding.update({locale:'de-DE'});const de=read();
      binding.update({hint:'Custom hint'});const custom=read();
      binding.update({hint:undefined,maxFileSize:Infinity});const unlimited=read();
      binding.update({maxFileSize:2048});const finite=read();
      const state=binding.getSnapshot();
      return {en,de,custom,unlimited,finite,sameFile:state.items[0].file===file,sameRow:host.querySelector('[data-upload-id]')===row,count:state.items.length};
    } finally {binding.destroy();host.remove();}
  });
  const fmt=(locale,n)=>new Intl.NumberFormat(locale,{style:'unit',unit:'kilobyte',unitDisplay:'short',maximumFractionDigits:1}).format(n);
  expect(actual).toEqual({en:{hint:'До '+fmt('en-US',3)+' на файл',hintHidden:false,footerHidden:false,size:fmt('en-US',1.5)},de:{hint:'До '+fmt('de-DE',3)+' на файл',hintHidden:false,footerHidden:false,size:fmt('de-DE',1.5)},custom:{hint:'Custom hint',hintHidden:false,footerHidden:false,size:fmt('de-DE',1.5)},unlimited:{hint:'',hintHidden:true,footerHidden:true,size:fmt('de-DE',1.5)},finite:{hint:'До '+fmt('de-DE',2)+' на файл',hintHidden:false,footerHidden:false,size:fmt('de-DE',1.5)},sameFile:true,sameRow:true,count:1});
});

test('rejection labels update without losing the rejection or authoritative selection',async ({page})=>{
  const actual=await page.evaluate(()=>{
    const host=document.body.appendChild(document.createElement('div'));
    const file=new File(['a'],'valid.txt',{type:'text/plain'}),bad=new File(['b'],'invalid.png',{type:'image/png'});
    const rejects=[];
    const binding=window.api.mountFileUpload(host,{files:[file],accept:'.txt',onReject:r=>rejects.push(r)});
    const row=host.querySelector('[data-upload-id]'),alert=host.querySelector('[role=alert]');
    try {
      binding.add([bad]);const before=binding.getSnapshot();const original=alert.textContent;
      binding.update({labels:{type:'Unsupported document'}});const updated=binding.getSnapshot();const translated=alert.textContent;
      binding.update({label:'New group'});const preserved=alert.textContent;
      binding.update({labels:undefined});const restored=alert.textContent;
      return {original,translated,preserved,restored,visible:!alert.hidden,reason:updated.rejections[0].reason,sameRejection:updated.rejections===before.rejections,sameBad:updated.rejections[0].file===bad,sameFile:updated.items[0].file===file,row:host.querySelector('[data-upload-id]')===row,rejections:rejects.length};
    } finally {binding.destroy();host.remove();}
  });
  expect(actual).toEqual({original:'invalid.png · Формат файла не поддерживается',translated:'invalid.png · Unsupported document',preserved:'invalid.png · Unsupported document',restored:'invalid.png · Формат файла не поддерживается',visible:true,reason:'type',sameRejection:true,sameBad:true,sameFile:true,row:true,rejections:1});
});
