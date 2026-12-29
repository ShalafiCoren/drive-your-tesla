/** Lo que se puede elegir del Model 3 de 2024, con los nombres que verá el jugador. */
import type { Settings, Version } from '../types';

/** Cifras oficiales de Tesla para Europa en 2024: segundos de 0 a 100 km/h, velocidad máxima y kilómetros WLTP (con las ruedas de 19 pulgadas; la Performance, con las suyas de 20). Con las que se conduce están en src/physics/params.ts. */
export const VERSIONES: { id: Version; nombre: string; cien: number; punta: number; km: number }[] = [
  { id: 'trasera', nombre: 'Trasera', cien: 6.1, punta: 201, km: 513 },
  { id: 'autonomia', nombre: 'Gran Autonomía', cien: 4.4, punta: 201, km: 629 },
  { id: 'performance', nombre: 'Performance', cien: 3.1, punta: 262, km: 528 },
];
/** Los ids son los de src/tesla/pintura.ts, y `color`, esa misma pintura en sRGB: lo usan las muestras del menú y las miniaturas sin wrap. */
export const PINTURAS: { id: string; nombre: string; color: string }[] = [
  { id: 'blanco', nombre: 'Blanco perla', color: '#e2e3e1' }, { id: 'plata', nombre: 'Plata', color: '#a2a4a6' }, { id: 'gris', nombre: 'Gris Stealth', color: '#45474a' },
  { id: 'negro', nombre: 'Negro', color: '#0c0c0d' }, { id: 'azul', nombre: 'Azul profundo', color: '#173471' }, { id: 'rojo', nombre: 'Rojo Ultra', color: '#9b1018' },
];
export const RUEDAS: { id: Settings['wheels']; nombre: string }[] = [{ id: '18', nombre: '18″ Photon' }, { id: '19', nombre: '19″ Nova' }, { id: '20', nombre: '20″ Warp' }];
export const ACABADOS: { id: Settings['finish']; nombre: string }[] = [{ id: 'brillo', nombre: 'Brillo' }, { id: 'satinado', nombre: 'Satinado' }, { id: 'mate', nombre: 'Mate' }, { id: 'perla', nombre: 'Perla' }];

export const version = (id: Version) => VERSIONES.find(v => v.id === id) ?? VERSIONES[2];
export const pintura = (id: string) => PINTURAS.find(p => p.id === id) ?? PINTURAS[0];
