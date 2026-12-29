/** Cambia el mundo de la ciudad por el del barrio. Se importa lo primero, antes que nada que pinte. */
import { MUNDO } from '../render/mundo';
import { DE_DIA, PIEZA_SOL } from './dia';
import { SITIO } from './sitio';

/** ?base=prueba_vista: teselas inventadas, para probar sin el mapa */
const otra = /[?&]base=(\w+)/.exec(location.search)?.[1]; SITIO.base = otra ? `barrio/${otra}/` : 'barrio/';
Object.assign(MUNDO, {
  titulo: 'Conduce por tu barrio', mapa: 'Mapa: © colaboradores de OpenStreetMap, IGN y Catastro', ajustes: { tope: 50, golpes: 'flojos', carril: false }, libre: true, conductor: false, lunas: .42, ...DE_DIA,
  piezas: [
    PIEZA_SOL,
    { name: 'barrio', title: 'El barrio', load: () => import('./barrio'), cls: 'Barrio', weight: 4, grupo: 'mundo' },
    { name: 'anillo', title: 'El resto del pueblo', load: () => import('./anillo'), cls: 'Anillo', weight: 1, grupo: 'mundo', luego: true },
    { name: 'mar', title: 'El mar', load: () => import('./mar'), cls: 'Mar', weight: 1, grupo: 'mundo' },
    { name: 'verde', title: 'Las plantas', load: () => import('./verde'), cls: 'Verde', weight: 2, grupo: 'mundo' },
    { name: 'hierba', title: 'La hierba seca', load: () => import('./hierba'), cls: 'Hierba', weight: 1, grupo: 'mundo' },
    { name: 'lejos', title: 'Lo lejano', load: () => import('./lejos'), cls: 'Lejos', weight: 1, grupo: 'mundo' },
    { name: 'cosas', title: 'Las cosas de la calle', load: () => import('./cosas'), cls: 'Cosas', weight: 1, grupo: 'calle' },
    { name: 'vecinos', title: 'La gente', load: () => import('./vecinos'), cls: 'Vecinos', weight: 2, grupo: 'calle', luego: true },
    { name: 'flecha', title: 'La flecha', load: () => import('./flecha'), cls: 'FlechaGuia', weight: 1, grupo: 'coche' },
    { name: 'outside', title: 'El coche', load: () => import('../render/outside'), cls: 'Outside', weight: 1, grupo: 'coche' },
    { name: 'probes', title: 'Los reflejos', load: () => import('../render/probes'), cls: 'Probes', weight: 1, grupo: 'coche' },
  ],
  adelanto: ['tesla/exterior.pack', 'stage/tex.json', 'car/pano.pack'],
  pista: async () => (await import('./suelo')).Suelo.carga(SITIO.base),
} satisfies Partial<typeof MUNDO>);
