/** Lo que comparten las pruebas de la física del Tesla: explanada, coche preparado y maniobras de ensayo. Todo corre en Node, sin ventana. */
// @ts-nocheck – corre en Node y el proyecto va sin los tipos de Node
import { Track } from '../src/world/track.ts';
import { Car, newControls } from '../src/physics/car.ts';
import { DT, G } from '../src/physics/params.ts';

export const KMH = 3.6, VERSIONES = ['trasera', 'autonomia', 'performance'];
/** Cuál de los dos coches se prueba: `node test/fisica.….ts anterior`, y si no se dice, el nuevo. */
export const CUAL = process.argv.includes('anterior') ? 'anterior' : 'nuevo';
/** número con n decimales en w caracteres */
export const f = (x, n = 2, w = 7) => (Number.isFinite(x) ? x.toFixed(n) : '–').padStart(w);
/** Una explanada lisa: recta de 14 km y 3 km de ancho. */
export const explanada = (agua = 0, largo = 14000) => Track.linea([[largo, 0]], { width: 3000, water: agua, ds: 5 });
/** El coche de una versión con todo lo que da: aceleración insana (en las otras dos es la estándar), batería al 90 %. */
export function coche(version, track = explanada(), ajustes = {}) { const c = new Car(track); c.use({ coche: CUAL, version, accel: 'insana', steering: 'estandar', stop: 'mantener', track: 0, ...ajustes }); c.drive.charge(.9); c.place(100, 0); return c; }
/** Lo coloca rodando y deja que se asienten muelles y neumáticos, manteniendo la velocidad. */
export function lanza(c, v, d = 0, seg = 1.2) { c.place(100, d, 0, v); const k = newControls(), q = { gas: 0, brake: 0 }; for (let i = 0; i < seg / DT; i++) { mantiene(c, k, q, v); c.step(k); } return k; }
export function mantiene(c, k, q, v) { const m = c.p.bodyMass + 4 * c.p.cornerMass; c.drive.pedals(m * 2.5 * (v - c.speed) + c.drive.drag(c.speed), Math.max(c.speed, 0), q); k.throttle = q.gas; k.brake = q.brake; }

/** Salida a fondo desde parado. Devuelve el segundo en que pasa por cada velocidad (km/h) y lo que recorre. */
export function acelera(c, marcas, tope = 60) {
  c.place(100, 0); const k = newControls(); for (let i = 0; i < .5 / DT; i++) c.step(k); const y0 = c.pos[1], t = {}, d = {}; let rueda = 0, i = 0, tMetros = null; k.throttle = 1;
  for (i = 0; i < tope / DT; i++) { c.step(k); const v = c.speed * KMH, x = c.pos[1] - y0; if (!rueda && x > .3048) rueda = i * DT; if (tMetros === null && x > 402.3) tMetros = i * DT; for (const m of marcas) if (t[m] === undefined && v >= m) { t[m] = i * DT; d[m] = x; } if (marcas.every(m => t[m] !== undefined) && tMetros !== null) break; } return { t, d, rueda, milla: tMetros };
}
/** Velocidad máxima en llano. */
export function punta(c) { lanza(c, 48, 0, .3); const k = newControls(); k.throttle = 1; let v = 0; for (let i = 0; i < 160 / DT; i++) { c.step(k); if (i % 480 === 0) { if (i > 4800 && c.speed - v < .002) break; v = c.speed; } } return c.speed * KMH; }
/** Frenada a fondo: metros de `de` a cero, contados desde que pasa por `de`. */
export function frena(c, de = 100) { const k = lanza(c, (de + 6) / KMH); k.throttle = 0; k.brake = 1; let y = null, t = 0, giro = 0; for (let i = 0; i < 20 / DT; i++) { c.step(k); if (y === null) { if (c.speed * KMH <= de) { y = c.pos[1]; t = c.t; } } else { giro = Math.max(giro, Math.abs(c.yaw)); if (c.speed < .05) break; } } return { m: c.pos[1] - y, t: c.t - t, giro }; }
/** Aceleración de lado que aguanta en un círculo de radio r: sube la velocidad muy poco a poco mientras un volante sencillo sigue el círculo. Devuelve g (media de un segundo) y cómo iba el coche. */
export function lateral(c, r = 50, sube = .22) {
  lanza(c, 10); const v0 = Math.sqrt(.5 * G * r * c.muY), k = newControls(), q = { gas: 0, brake: 0 }; c.place(100, 0, 0, v0); const cx = c.pos[0] + r, cy = c.pos[1]; let best = { g: 0 }, sum = 0, n = 0, v = v0, st = Math.atan(c.p.wheelbase / r), vuelta = 0;
  for (let i = 0; i < 70 / DT; i++) {
    v += sube * DT; mantiene(c, k, q, v); k.throttle = Math.min(k.throttle, .9); const dx = c.pos[0] - cx, dy = c.pos[1] - cy, R = Math.hypot(dx, dy), out = R - r, V = Math.hypot(c.vel[0], c.vel[1]), vr = (c.vel[0] * dx + c.vel[1] * dy) / R; st += (.05 * out + .10 * vr) * DT * 1.6; const goal = st + .035 * out + .05 * vr; k.steer += Math.max(-.6 * DT, Math.min(.6 * DT, Math.min(goal, .30) - k.steer)); c.step(k);
    if (i * DT > 4) { sum += V * V / R / G; n++; if (n === 480) { if (Math.abs(out) < 1.0 && sum / n > best.g) best = { g: sum / n, v: V * KMH, volante: c.steerNow, balanceo: Math.abs(c.roll) * 57.3, cola: Math.abs(Math.atan2(c.sideSpeed + c.rot[2] * (c.p.cgY - c.p.yRear) * -1, V)) * 57.3, esc: c.esc.work, R }; sum = n = 0; } if (out > 4) break; }
  } return best;
}
/** Suelta el pedal a v0 km/h y mira cuánto frena al pasar por cada velocidad, m/s². */
export function suelta(c, marcas) { const k = lanza(c, (marcas[0] + 14) / KMH), out = {}; k.brake = 0; let v = c.speed, tot = 0, y = c.pos[1], ini = c.pos[1]; const de = {}; for (let i = 0; i < 40 / DT; i++) { k.throttle = 0; c.step(k); if (i % 24 === 23) { const a = (v - c.speed) / (24 * DT); for (const m of marcas) if (out[m] === undefined && c.speed * KMH <= m) out[m] = a; for (const m of [100, 50]) if (de[m] === undefined && c.speed * KMH <= m) de[m] = c.pos[1]; v = c.speed; } if (c.speed < .01) break; tot = c.t; } return { a: out, parada: { de50: c.pos[1] - de[50] }, v: c.speed, c }; }
/** Diámetro de giro entre bordillos: a paso de persona con el volante a tope, lo que traza el borde de fuera de la rueda delantera de fuera. */
export function giro(c) { c.place(3000, 0); const k = newControls(), q = { gas: 0, brake: 0 }; k.steer = c.p.steerMax; const P = []; for (let i = 0; i < 60 / DT; i++) { mantiene(c, k, q, 1.3); c.step(k); if (i > 5 / DT && i % 240 === 0) { const R = c.R, x = -c.p.half[0] - c.p.tyreW / 2, y = c.p.yFront - c.p.cgY; P.push([c.pos[0] + R[0] * x + R[3] * y, c.pos[1] + R[1] * x + R[4] * y]); } } let D = 0; for (const a of P) for (const b of P) D = Math.max(D, Math.hypot(a[0] - b[0], a[1] - b[1])); return D; }
/** Consumo a velocidad constante, kWh/100 km. */
export function consumo(c, v) { lanza(c, v / KMH, 0, 3); const k = newControls(), q = { gas: 0, brake: 0 }; let e = 0, y = c.pos[1]; for (let i = 0; i < 10 / DT; i++) { mantiene(c, k, q, v / KMH); c.step(k); e += c.drive.power * DT; } return e / 3600 / (c.pos[1] - y) * 100; }
