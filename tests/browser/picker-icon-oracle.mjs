// Path geometry and drawing attributes: Tabler Icons v3.51.0, outline
// paperclip.svg (74ad11e5), upload.svg (b20864d2), plus.svg (38856640).
// Rendered sizes preserve the existing Palm UI picker design; the SVGs are
// decorative and the actual picker buttons retain their accessible names.
const upload = ["M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2", "M7 9l5 -5l5 5", "M12 4l0 12"];
export const pickerIcons = [
  {picker:'#field [data-upload-picker]', selector:'.palm-ui-file-upload__file-icon svg', size:'18', name:'Выбрать файлы', paths:["M15 7l-6.5 6.5a1.5 1.5 0 0 0 3 3l6.5 -6.5a3 3 0 0 0 -6 -6l-6.5 6.5a4.5 4.5 0 0 0 9 9l6.5 -6.5"]},
  {picker:'#field [data-upload-picker]', selector:':scope > svg', size:'18', name:'Выбрать файлы', paths:upload},
  {picker:'#drop [data-upload-picker]', selector:'.palm-ui-file-upload__drop-icon svg', size:'20', name:'Выбрать файлы', paths:upload},
  {picker:'#images [data-upload-picker]', selector:'svg', size:'24', name:'Добавить изображения', paths:["M12 5l0 14", "M5 12l14 0"]},
];
export const outline = {viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'2','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'};

export async function assertPickerIcons(page, expect) {
  for (const {picker, selector, size, name, paths} of pickerIcons) {
    const button = page.locator(picker);
    await expect(button).toHaveAccessibleName(name);
    const svg = button.locator(selector);
    await expect(svg).toHaveCount(1);
    await expect(svg).toHaveJSProperty('namespaceURI', 'http://www.w3.org/2000/svg');
    for (const [attribute, value] of Object.entries({...outline, width:size, height:size})) {
      await expect(svg).toHaveAttribute(attribute, value);
    }
    await expect(svg.locator(':scope > *')).toHaveCount(paths.length);
    await expect(svg.locator('path')).toHaveCount(paths.length);
    for (const [index, path] of paths.entries()) {
      await expect(svg.locator('path').nth(index)).toHaveAttribute('d', path);
    }
  }
}
