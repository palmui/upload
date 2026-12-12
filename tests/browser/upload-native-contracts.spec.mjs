import {test, expect} from './coverage-fixture.mjs';

test.beforeEach(async ({page}) => {
  await page.goto('/tests/browser/fixture.html');
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
});

test('public pick and picker activation respect connection, disabled state and disposal', async ({page}) => {
  const actual = await page.evaluate(() => {
    const host = document.body.appendChild(document.createElement('div'));
    const binding = window.api.mountFileUpload(host);
    const root = host.querySelector('[data-mode=field]');
    const picker = host.querySelector('[data-upload-picker]');
    const input = binding.input;
    let clicks = 0;
    input.addEventListener('click', event => { clicks++; event.preventDefault(); });
    try {
      binding.pick(); const direct = clicks;
      picker.click(); const native = clicks;
      binding.update({disabled: true});
      binding.pick(); picker.click(); const disabled = clicks;
      binding.update({disabled: false});
      binding.pick(); const enabled = clicks;
      host.remove(); binding.pick(); const detached = clicks;
      document.body.append(host); binding.pick(); const reconnected = clicks;
      binding.destroy();
      // A caller-retained, reattached former root must not revive the binding.
      host.append(root); binding.pick(); picker.click();
      return {direct, native, disabled, enabled, detached, reconnected, disposed: clicks, inputIsNative: input instanceof HTMLInputElement && input.type === 'file'};
    } finally { binding.destroy(); host.remove(); }
  });
  expect(actual).toEqual({direct:1,native:2,disabled:2,enabled:3,detached:3,reconnected:4,disposed:4,inputIsNative:true});
});

test('public focus targets the live picker and cannot steal focus after disposal', async ({page}) => {
  const actual = await page.evaluate(() => {
    const outside = document.body.appendChild(document.createElement('button'));
    const host = document.body.appendChild(document.createElement('div'));
    const binding = window.api.mountFileUpload(host);
    const root = host.querySelector('[data-mode=field]');
    const picker = host.querySelector('[data-upload-picker]');
    try {
      outside.focus(); const outsideInitially = document.activeElement === outside;
      binding.focus({preventScroll:true}); const live = document.activeElement === picker;
      binding.update({disabled:true}); outside.focus(); binding.focus();
      const disabled = document.activeElement === outside;
      binding.update({disabled:false}); binding.focus(); const reenabled = document.activeElement === picker;
      binding.destroy(); host.append(root); outside.focus(); binding.focus();
      return {outsideInitially,live,disabled,reenabled,disposed:document.activeElement===outside};
    } finally {binding.destroy();host.remove();outside.remove();}
  });
  expect(actual).toEqual({outsideInitially:true,live:true,disabled:true,reenabled:true,disposed:true});
});

test('detached mount rejects without altering caller children and allows a later connected mount', async ({page}) => {
  const actual = await page.evaluate(() => {
    const host = document.createElement('div');
    const keep = host.appendChild(document.createElement('span')); keep.textContent='Caller content';
    let error = null, unexpected;
    try {
      try { unexpected = window.api.mountFileUpload(host); } catch (failure) { error = failure.message; }
      const unchanged = host.children.length===1 && host.firstElementChild===keep;
      unexpected?.destroy();
      document.body.append(host);
      const binding=window.api.mountFileUpload(host);
      const mounted = host.contains(binding.input) && host.firstElementChild===keep;
      binding.destroy();
      return {error,unchanged,mounted,after:host.children.length===1 && host.firstElementChild===keep && keep.textContent==='Caller content'};
    } finally {unexpected?.destroy();host.remove();}
  });
  expect(actual).toEqual({error:'Upload requires a connected, unbound host',unchanged:true,mounted:true,after:true});
});

test('native form retains caller fields and file selection never submits or serializes the transport input', async ({page}) => {
  const actual = await page.evaluate(() => {
    const form=document.body.appendChild(document.createElement('form'));
    const caller=form.appendChild(document.createElement('input')); caller.name='subject'; caller.value='Document';
    const host=form.appendChild(document.createElement('div'));
    let submissions=0, pickerClicks=0;
    form.addEventListener('submit', event=>{submissions++;event.preventDefault();});
    const calls=[];
    const binding=window.api.mountFileUpload(host,{upload(file,ctx){return new Promise(()=>calls.push({file,ctx}));}});
    const input=binding.input;
    input.addEventListener('click', event=>{pickerClicks++;event.preventDefault();});
    try {
      const picker=host.querySelector('[data-upload-picker]'); picker.click();
      const transfer=new DataTransfer();transfer.items.add(new File(['doc'],'report.txt',{type:'text/plain'}));
      input.files=transfer.files;
      const before=[...new FormData(form).entries()].map(([key,value])=>[key,typeof value==='string'?value:value.name]);
      input.dispatchEvent(new Event('change',{bubbles:true}));
      const selected=binding.getSnapshot().items[0].file;
      const cleared=input.value==='' && input.files.length===0;
      const upload=[...host.querySelectorAll('button')].find(button=>button.textContent==='Загрузить');
      upload.click();
      const types=[...host.querySelectorAll('button')].map(button=>button.type);
      host.querySelector('button[data-action=remove]').click();
      return {before,after:[...new FormData(form).entries()],unnamed:!input.hasAttribute('name'),cleared,pickerClicks,submissions,types,started:calls.length,sameFile:calls[0]?.file===selected,selectedName:selected.name,aborted:calls[0]?.ctx.signal.aborted,remaining:binding.getSnapshot().items.length};
    } finally {binding.destroy();form.remove();}
  });
  expect(actual).toEqual({before:[['subject','Document']],after:[['subject','Document']],unnamed:true,cleared:true,pickerClicks:1,submissions:0,types:['button','button','button','button','button'],started:1,sameFile:true,selectedName:'report.txt',aborted:true,remaining:0});
});

for (const mode of ['field','dropzone','images']) {
  test('native input policy follows defaults and explicit updates: '+mode, async ({page}) => {
    const actual = await page.evaluate(mode => {
      const host=document.body.appendChild(document.createElement('div'));
      const factory={field:window.api.mountFileUpload,dropzone:window.api.mountFileDropzone,images:window.api.mountImageUpload}[mode];
      const binding=factory(host);
      const input=binding.input, picker=host.querySelector('[data-upload-picker]');
      const read=()=>({multiple:input.multiple,accept:input.accept,disabled:input.disabled,pickerDisabled:picker.disabled});
      try {
        const initial=read();
        binding.update({multiple:mode==='field',accept:'.pdf',disabled:true}); const explicit=read();
        binding.update({multiple:undefined,accept:undefined,disabled:undefined}); const reset=read();
        return {initial,explicit,reset,retained:host.querySelector('input[type=file]')===input,hidden:input.hidden};
      } finally {binding.destroy();host.remove();}
    }, mode);
    const defaults={multiple:mode!=='field',accept:mode==='images'?'image/*,.png,.jpg,.jpeg,.gif,.webp,.avif,.svg,.bmp,.ico,.tiff,.heic,.heif':'',disabled:false,pickerDisabled:false};
    expect(actual).toEqual({initial:defaults,explicit:{multiple:mode==='field',accept:'.pdf',disabled:true,pickerDisabled:true},reset:defaults,retained:true,hidden:true});
  });
}
