/** Reglas de la vuelta: donde espera el coche, cuantas vueltas, tiempos por sector, el tiempo que hace y el mejor tiempo de cada version. */
import type { Version, Weather } from '../types.ts';
import type { Track } from '../world/track.ts';

/** Metros antes de la linea en los que espera el coche (su centro), y el carril: el de la derecha del centro. */
export const PARRILLA = { s: -8.6, d: 2.6 };
/** Donde espera el coche en este mundo: en el circuito, la parrilla; en el barrio, donde diga el. */
export function espera(T: Track): { s: number; d: number; rumbo: number } { const L = T.libre; return L ? { s: L.inicio.y, d: L.inicio.x, rumbo: L.inicio.rumbo } : { ...PARRILLA, rumbo: 0 }; }
/** Fracciones de la vuelta en las que se toma el tiempo de paso. */
export const SECTORES = [1 / 3, 2 / 3];
/** Segundos de la cuenta atras: cada segundo se enciende un semaforo rojo; al apagarse los cinco, se sale. La primera vez, antes, se ve el coche despacio. */
export const CUENTA = 6.5, OTRA_VEZ = 5;
/** Se acaba el mundo por ahi: metros del centro de la calle a partir de los que el coche vuelve solo. */
export const LEJOS = 45;

export const newWeather = (): Weather => ({ rain: 0, sun: 0, sunAzimuth: 0, sunElevation: .1, fog: 1, sky: 1 });

export interface Mejor { vuelta: number; sectores: number[]; fecha: string }
const clave = (v: string) => 'conduce-tesla.mejor.' + v;
const caja = () => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };
export function leeMejor(v: string): Mejor | null { try { const o = JSON.parse(caja()?.getItem(clave(v)) ?? 'null'); return o && o.vuelta > 0 && Array.isArray(o.sectores) ? o : null; } catch { return null; } }
/** De qué coche es una vuelta: cada uno guarda la suya. */
export const deQuien = (s: { coche: string; version: Version }) => (s.coche === 'anterior' ? 'anterior-' : '') + s.version;
export function guardaMejor(v: string, m: Mejor) { try { caja()?.setItem(clave(v), JSON.stringify(m)); } catch { /* ventana privada o sin sitio */ } }
