// Probe native DOM behavior independently of the Upload implementation.
export async function nativeBlurCount(page, operation, shadow = false) {
  const result = await page.evaluate(({operation, shadow}) => {
    const host = document.body.appendChild(document.createElement('div'));
    const tree = shadow ? host.attachShadow({mode:'open'}) : document;
    const parent = shadow ? tree : host;
    const list = parent.appendChild(document.createElement('ul'));
    const first = list.appendChild(document.createElement('li'));
    const second = list.appendChild(document.createElement('li'));
    const row = operation === 'remove' ? first : second;
    const button = row.appendChild(document.createElement('button'));
    const other = (row === first ? second : first).appendChild(document.createElement('button'));
    button.textContent = 'Target'; other.textContent = 'Other';
    let count = 0;
    try {
      button.focus();
      const focused = tree.activeElement === button;
      button.addEventListener('blur', () => { count++; }, {once:true});
      if (operation === 'remove') row.remove();
      else list.insertBefore(second, first);
      return {focused, mutated: operation === 'remove' ? !row.isConnected : list.firstElementChild === second, count};
    } finally { host.remove(); }
  }, {operation, shadow});
  if (!result.focused || !result.mutated || ![0, 1].includes(result.count)) {
    throw new Error('Invalid independent native focus probe: ' + JSON.stringify(result));
  }
  console.log('NATIVE_BLUR', operation, shadow ? 'shadow' : 'document', result.count);
  return result.count;
}
