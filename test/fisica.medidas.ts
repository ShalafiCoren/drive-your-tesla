/** Mide las tres versiones de cada Model 3 como lo haría una revista y las compara con los ensayos de verdad. De dónde sale cada número real: docs/fisica_tesla.md.
 *
 *    node test/fisica.medidas.ts [nuevo|anterior] [trasera|autonomia|performance] [seco|mojado] */
// @ts-nocheck – corre en Node y el proyecto va sin los tipos de Node
import { VERSIONES, acelera, coche, consumo, explanada, f, frena, giro, lateral, punta, suelta } from './fisica.lib.ts';

/** Lo real: [valor, de dónde]. Los 0-100 van sin el pie de regalo (rollout) de las pruebas americanas. */
const REAL = { nuevo: {
  trasera: { a50: [3.0, 'AUTO BILD'], a100: [6.3, 'AUTO BILD'], a130: [9.6, 'AUTO BILD'], a160: [14.3, 'AUTO BILD'], r80: [3.5, 'AUTO BILD'], punta: [201, 'ADAC'], frena: [38.4, 'AUTO BILD y ADAC'], lado: [.85, 'C&D .84 (misma goma y chasis)'], giro: [11.7, 'Tesla'], a100reg: [NaN, 'la limita la batería, 60 kW'], a50reg: [2.06, 'SAE .21 g'], a20reg: [2.06, 'SAE .21 g'] },
  autonomia: { a100: [4.5, 'ArenaEV 4,48 y Bevolt 4,54'], r80: [2.4, 'Bevolt'], milla: [12.7, 'Bevolt'], punta: [201, 'Tesla'], frena: [37.0, 'ArenaEV'], lado: [.88, 'Edmunds .92, C&D .84'], giro: [11.7, 'Tesla'], a100reg: [NaN, 'la limita la batería, 85 kW'], a50reg: [2.06, 'SAE .21 g'], a20reg: [2.06, 'SAE .21 g'], g110: [14.7, 'Bevolt'], g130: [18.6, 'Bevolt'] },
  performance: { a100: [3.2, 'Edmunds 3,0 a 96,6'], a160: [7.0, 'C&D 6,8 + rollout'], a200: [11.0, 'C&D y Edmunds: milla a 200 km/h'], milla: [11.2, 'C&D 11,0 + rollout'], punta: [261, 'Tesla'], frena: [36.0, 'Edmunds y MT, 33,4 m desde 96,6'], lado: [.95, 'C&D .92, MT .95, Edmunds .97'], giro: [11.7, 'Tesla'], a100reg: [NaN, 'la limita la batería, 90 kW'], a50reg: [2.06, 'SAE .21 g'], a20reg: [2.06, 'SAE .21 g'] },
}, anterior: {
  trasera: { a100: [6.3, 'RACV (Tesla dice 6,1)'], r60: [2.8, 'ADAC 2022'], punta: [225, 'Tesla y ADAC'], frena: [34.4, 'ADAC, goma de verano (37,9 con la de cuatro estaciones)'], lado: [.90, 'ESTIMADO: .84 y .85 con cuatro estaciones, .95 la Performance'], giro: [11.6, 'Tesla'], a100reg: [NaN, 'la limita la batería, 60 kW'], a50reg: [2.06, 'SAE .21 g'], a20reg: [2.06, 'SAE .21 g'] },
  autonomia: { a100: [4.5, 'Auto Zeitung (Tesla dice 4,4)'], r60: [2.1, 'ADAC, el nuevo, que lleva los mismos motores'], punta: [233, 'Tesla'], frena: [35.3, 'ADAC 34,1, Auto Zeitung 36,4 y 35,5'], lado: [.90, 'ESTIMADO: .84 y .85 con cuatro estaciones, .95 la Performance'], giro: [11.6, 'Tesla'], a100reg: [NaN, 'la limita la batería, 85 kW'], a50reg: [2.06, 'SAE .21 g'], a20reg: [2.06, 'SAE .21 g'] },
  performance: { a50: [1.7, 'AUTO BILD'], a100: [3.6, 'AUTO BILD y ams 3,6, Auto Zeitung 3,5'], a130: [5.7, 'AUTO BILD'], a160: [8.7, 'AUTO BILD'], a180: [11.3, 'AUTO BILD'], a200: [14.9, 'AUTO BILD'], r60: [1.6, 'AUTO BILD'], r80: [2.1, 'AUTO BILD'], punta: [261, 'Tesla'], frena: [35.0, 'AUTO BILD 34,3, C&D 35,3, Auto Zeitung 36,0 y 35,2'], lado: [.955, 'C&D .95 y .96'], giro: [11.6, 'Tesla'], a100reg: [NaN, 'la limita la batería, 85 kW'], a50reg: [2.06, 'SAE .21 g'], a20reg: [2.06, 'SAE .21 g'] },
} };
const NOMBRE = { a50: '0-50 km/h, s', a100: '0-100 km/h, s', a130: '0-130 km/h, s', a160: '0-160 km/h, s', a180: '0-180 km/h, s', a200: '0-200 km/h, s', r60: '60-100 km/h, s', r80: '80-120 km/h, s', milla: '400 m, s', punta: 'velocidad máxima', frena: '100-0 km/h, m', lado: 'lateral R50, g', giro: 'giro, m', a100reg: 'suelta a 100, m/s²', a50reg: 'suelta a 50, m/s²', a20reg: 'suelta a 20, m/s²', gasto: 'kWh/100 a 90', g110: 'kWh/100 a 110', g130: 'kWh/100 a 130' };

export function mide(version, agua = 0, cual = 'nuevo') {
  const t = explanada(agua), m = {}, listo = () => coche(version, t, { coche: cual }), c = listo(), a = acelera(c, [50, 60, 80, 96.56, 100, 120, 130, 160, 180, 200]); for (const v of [50, 100, 130, 160, 180, 200]) m['a' + v] = a.t[v]; m.r60 = a.t[100] - a.t[60]; m.milla = a.milla; m.rollout = a.t[96.56] - a.rueda; m.r80 = a.t[120] - a.t[80];
  m.punta = punta(listo()); const b = frena(listo()); m.frena = b.m; m.recto = b.giro * 57.3; const l = lateral(listo()); m.lado = l.g; m.curva = l; const s = suelta(listo(), [100, 50, 20]); m.a100reg = s.a[100]; m.a50reg = s.a[50]; m.a20reg = s.a[20]; m.para = s.parada.de50; m.giro = giro(listo());
  if (!agua) { const g = listo(); m.gasto = consumo(g, 90); m.g110 = consumo(g, 110); m.g130 = consumo(g, 130); } return m;
}

if (process.argv[1]?.endsWith('fisica.medidas.ts')) {
  const pide = process.argv.slice(2), elige = lista => lista.filter(v => !pide.some(p => lista.includes(p)) || pide.includes(v)), van = elige(VERSIONES), suelos = elige(['seco', 'mojado']);
  for (const cual of elige(['nuevo', 'anterior'])) { let peor = 0; const nombre = v => v.toUpperCase() + (cual === 'nuevo' ? '' : ' ANTERIOR');
  for (const v of van) {
    if (suelos.includes('seco')) {
      const m = mide(v, 0, cual); console.log(`\n${nombre(v)} · seco\n  ${'medida'.padEnd(20)}${'aquí'.padStart(8)}${'real'.padStart(8)}${'error'.padStart(8)}   de dónde`);
      for (const [k, [r, de]] of Object.entries(REAL[cual][v])) { const e = (m[k] / r - 1) * 100; if (['a100', 'frena', 'lado', 'punta'].includes(k)) peor = Math.max(peor, Math.abs(e)); console.log(`  ${NOMBRE[k].padEnd(20)}${f(m[k], 2, 8)}${f(r, 2, 8)}${f(e, 1, 7)}%   ${de}`); }
      console.log(`  (0-60 mph con el pie de regalo ${f(m.rollout, 2, 4)} s · para solo desde 50 en ${f(m.para, 1, 4)} m · en curva: ${f(m.curva.v, 0, 3)} km/h, balanceo ${f(m.curva.balanceo, 1, 3)}°, volante ${f(m.curva.volante * 57.3, 1, 3)}°, cola ${f(m.curva.cola, 1, 3)}° · al frenar se tuerce ${f(m.recto, 2, 4)}°)`);
    }
    if (suelos.includes('mojado')) { const m = mide(v, .0008, cual); console.log(`\n${nombre(v)} · mojado (0,8 mm)\n  0-100 ${f(m.a100, 2, 5)} s · 100-0 ${f(m.frena, 1, 5)} m · lateral ${f(m.lado, 2, 4)} g · punta ${f(m.punta, 0, 4)} km/h · suelta a 100/50/20 ${f(m.a100reg, 2, 4)} ${f(m.a50reg, 2, 4)} ${f(m.a20reg, 2, 4)} m/s²`); }
  }
  if (suelos.includes('seco')) console.log(`\npeor error en 0-100, 100-0, lateral y velocidad máxima: ${f(peor, 1, 4)} %`); }
}
