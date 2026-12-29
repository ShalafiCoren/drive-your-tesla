/** Números como se escriben en España: coma decimal y signo menos de verdad. Los tiempos se cortan, no se redondean, como hacen los cronometradores. */
const dos = (n: number, k = 2) => String(n).padStart(k, '0');

/** Segundos → «1:12,48»; por debajo del minuto, «0:42,30». */
export function reloj(t: number | null | undefined, cifras = 2): string {
  if (t == null || !Number.isFinite(t)) return '–'; const k = 10 ** cifras, n = Math.floor(Math.max(0, t) * k + 1e-6), s = Math.floor(n / k);
  return Math.floor(s / 60) + ':' + dos(s % 60) + (cifras ? ',' + dos(n % k, cifras) : '');
}
/** Diferencia en segundos → «+0,31» o «−0,31». */
export function dif(d: number, cifras = 2): string { const a = Math.abs(d).toFixed(cifras); return (Number(a) === 0 ? '±' : d < 0 ? '−' : '+') + a.replace('.', ','); }
export const coma = (n: number, cifras = 1) => n.toFixed(cifras).replace('.', ',');

export type Unidades = 'km/h' | 'mph';
/** Metros por segundo → km/h o mph enteros. */
export const velocidad = (v: number, u: Unidades) => Math.round(Math.abs(v) * (u === 'mph' ? 2.236936 : 3.6));
/** Kilómetros → «412 km» o «256 mi». */
export const kilometros = (km: number, u: Unidades) => u === 'mph' ? Math.round(km / 1.609344) + ' mi' : Math.round(km) + ' km';
export const entre = (v: number, a: number, b: number) => v < a ? a : v > b ? b : v;
/** Para buscar sin acentos ni mayúsculas. */
export const llano = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** «1024 × 1024» no se parte entre dos renglones. */
export const junto = (s: string) => s.replace(/ × /g, '\u00a0×\u00a0');
