export function createFileSizeFormatter(locale = 'ru'): (bytes: number) => string {
  let language = locale;
  try { language = Intl.getCanonicalLocales(locale)[0] ?? 'en'; } catch (error) { if (!(error instanceof RangeError)) throw error; language = 'en'; }
  const units = ['byte','kilobyte','megabyte','gigabyte'] as const;
  const formatters = units.map(unit => new Intl.NumberFormat(language,{style:'unit',unit,unitDisplay:'short',maximumFractionDigits:1}));
  return bytes => {
    const n = Number.isFinite(bytes) ? Math.max(0,bytes) : 0;
    const index = n >= 1 ? Math.min(units.length-1,Math.floor(Math.log(n)/Math.log(1024))) : 0;
    return formatters[index]!.format(n/1024**index);
  };
}
