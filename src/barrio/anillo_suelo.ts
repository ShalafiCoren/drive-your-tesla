/** Lo que pisa el coche en las teselas lejanas. Lo pide suelo.ts; el paquete lo hace tu-barrio/mundo/haz_anillo.py (pisa) y las cuentas estan en anillo_nucleo.ts. Vale igual en Node. */
import { parsePack } from '../core/pack.ts';
import { aparte } from './anillo_nucleo.ts';

export interface Lejana {
  /** la losa de siempre */ z: Float32Array; borde: Uint8Array; acera: Uint8Array; tipo: Uint8Array;
  /** 5 por muro: x0 y0 x1 y1 alto(cota); 0 muro, 1 valla, 2 fachada; y lo que da haz_suelo.puntas() */ muros: Float32Array; clase: Uint8Array; de: Uint8Array; a: Uint8Array; sigue: Int32Array;
  /** 5 por objeto: x y radio alto(cota) tipo */ objetos: Float32Array; tipos: string[];
  /** 8 por trozo: x0 y0 z0 x1 y1 z1 medio lados */ puentes?: Float32Array;
}
const LADO = 250, TABLAS = ['z', 'a_xy', 'a_n', 'a_h', 'u', 'u_t', 'w_xy', 'w_n', 'w_k', 'o_xy', 'o_k', 'puentes'];

export async function leeLejana(tx: number, ty: number, trae: (ruta: string) => Promise<Uint8Array>): Promise<Lejana> {
  const p = parsePack<{ zb: number; tipos: string[] }>(await trae(`anillo_suelo/${tx}_${ty}.pack`), `anillo_suelo/${tx}_${ty}`), hay = TABLAS.filter(k => p.has(k)), b = await Promise.all(hay.map(k => p.bytes(k))), s = Object.fromEntries(hay.map((k, i) => [k, b[i]]));
  return { ...await aparte('losa', { zb: p.meta.zb, x0: tx * LADO, y0: ty * LADO, s }), tipos: p.meta.tipos };
}
