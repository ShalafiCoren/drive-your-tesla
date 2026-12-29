/** La pantalla del centro, en vivo: velocidad, límite, marcha, batería, el coche en su carril y el plano que gira con el rumbo, con el próximo giro.
 *  Se dibuja en un lienzo; cabin.ts lo sube a la tarjeta y car.wgsl lo enseña encendido (luz 9). */
import type { FrameInput } from '../render/parts';
import { Track } from '../world/track';

/** medidas del dibujo (la pantalla real mide 341 x 217 mm) y del lienzo, que se estira hasta ellas */
const W = 760, H = 448, LW = 1024, LH = 518, IZQ = 254, ABAJO = 396, LETRA = '"Special Gothic", Bahnschrift, "DIN Alternate", "Segoe UI", sans-serif';
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Un tramo de calle de un mapa abierto. */
interface Via { linea: [number, number][]; ancho: number; nombre: string }
export class Pantalla {
  readonly lienzo = new OffscreenCanvas(LW, LH); private c = this.lienzo.getContext('2d', { alpha: false })!; private antes = -1e9; private clave = ''; private rumbo = 0; private giro = 0; private pista: Track | null = null; private linea: [number, number][] = []; private cruces: [number, number, number, number][] = [];

  /** Dibuja si toca: 30 veces por segundo para quien va dentro, 5 para quien mira desde fuera. Devuelve true cuando ha cambiado. */
  pinta(i: FrameInput): boolean {
    const ahora = performance.now(); if (!i.state || ahora - this.antes < (i.cockpit ? 32 : 200)) return false; const dt = Math.min(1, (ahora - this.antes) / 1000); this.antes = ahora;
    const s = i.state, v = Math.round(Math.abs(i.speed) * 3.6), m = i.car, a = Math.atan2(m[4], m[5]); let d = a - this.rumbo; d -= Math.round(d / (2 * Math.PI)) * 2 * Math.PI; this.rumbo += d * (1 - Math.exp(-dt * 6));
    const clave = [v, s.gear, Math.round(s.soc * 100), s.brakeLight > .1, Math.round(s.power / 4), Math.round(m[12] * 2), Math.round(m[13] * 2), Math.round(this.rumbo * 200)].join(); if (clave === this.clave) return false; this.clave = clave;
    if (Track.last !== this.pista) this.mide(Track.last); const c = this.c; c.setTransform(LW / W, 0, 0, LH / H, 0, 0); c.fillStyle = '#111316'; c.fillRect(0, 0, W, H); this.plano(i); this.aviso(i); this.coche(i, v); this.barra(); c.setTransform(1, 0, 0, 1, 0, 0); return true;
  }

  /** El trazado una vez, cada 4 m, y las calles alargadas más allá de sus esquinas: la ciudad sigue. */
  private mide(t: Track | null) {
    this.pista = t; this.linea = []; this.cruces = []; if (!t) return; const n = Math.max(2, Math.round(t.length / 4)), p = t.sample(0); for (let k = 0; k <= n; k++) { t.sample(k / n * t.length, p); this.linea.push([p.x, p.y]); }
    for (const q of t.meta.streets ?? []) { const l = q.s1 >= q.s0 ? q.s1 - q.s0 : q.s1 - q.s0 + t.length, a = t.sample(q.s0 + l * .25), x0 = a.x, y0 = a.y; const b = t.sample(q.s0 + l * .75), e = Math.hypot(b.x - x0, b.y - y0) || 1, ux = (b.x - x0) / e, uy = (b.y - y0) / e; this.cruces.push([x0 - ux * 900, y0 - uy * 900, x0 + ux * 900, y0 + uy * 900]); }
  }

  private plano(i: FrameInput) {
    const c = this.c, t = this.pista; c.save(); c.beginPath(); c.rect(IZQ, 0, W - IZQ, ABAJO); c.clip(); c.translate((IZQ + W) / 2, ABAJO * .68); c.rotate(-this.rumbo); const k = lerp(1.15, .62, Math.min(1, Math.abs(i.speed) / 30)); c.scale(k, -k); c.translate(-i.car[12], -i.car[13]); c.lineCap = c.lineJoin = 'round';
    const raya = (ps: [number, number][], ancho: number, color: string) => { c.beginPath(); ps.forEach(([x, y], j) => j ? c.lineTo(x, y) : c.moveTo(x, y)); c.lineWidth = ancho; c.strokeStyle = color; c.stroke(); };
    const calles = (t?.libre as unknown as { red?: { tramos: Via[] } } | null)?.red?.tramos; if (calles) { this.vias(i, calles, raya); c.restore(); this.flecha(); return; }
    // manzanas: calles menores paralelas a las grandes, cada 90 m
    for (const [x0, y0, x1, y1] of this.cruces) { const l = Math.hypot(x1 - x0, y1 - y0), nx = (y1 - y0) / l * 90, ny = -(x1 - x0) / l * 90; for (const j of [-2, -1, 1, 2]) raya([[x0 + nx * j, y0 + ny * j], [x1 + nx * j, y1 + ny * j]], 5, '#1e2126'); }
    for (const [x0, y0, x1, y1] of this.cruces) raya([[x0, y0], [x1, y1]], 13, '#31353c'); if (t) {
      raya(this.linea, 15, '#3b4048'); const n = this.linea.length - 1, j0 = Math.round(t.lap(i.sd[0]) / t.length * n), ruta: [number, number][] = [[i.car[12], i.car[13]]]; for (let j = 2; j < 190; j++) { const q = j0 + j; if (q > n && !t.closed) break; ruta.push(this.linea[q % n]); } raya(ruta, 11, '#2b7cf5');
    }
    c.restore(); this.flecha();
  }
  private flecha() {
    const c = this.c; c.save(); c.translate((IZQ + W) / 2, ABAJO * .68); c.fillStyle = '#ffffff'; c.beginPath(); c.arc(0, 0, 17, 0, 7); c.fill(); c.fillStyle = '#e2363c'; c.beginPath(); c.moveTo(0, -12); c.lineTo(9, 9); c.lineTo(0, 4); c.lineTo(-9, 9); c.fill(); c.restore();
  }

  /** Un mapa de verdad: las calles que hay alrededor, de las estrechas a las anchas. Se reparten una vez por casillas de 200 m. */
  private vias(i: FrameInput, calles: Via[], raya: (ps: [number, number][], ancho: number, color: string) => void) {
    const L = 200, clave = (x: number, y: number) => Math.floor(x / L) + ',' + Math.floor(y / L); if (this.repartidas !== calles) { this.repartidas = calles; this.casillas.clear(); calles.forEach(q => { const en = new Set<string>(); q.linea.forEach(([x, y], k) => { en.add(clave(x, y)); if (k) { const [a, b] = q.linea[k - 1], n = Math.ceil(Math.hypot(x - a, y - b) / L); for (let j = 1; j < n; j++) en.add(clave(a + (x - a) * j / n, b + (y - b) * j / n)); } }); for (const k of en) { const l = this.casillas.get(k); if (l) l.push(q); else this.casillas.set(k, [q]); } }); }
    const x = i.car[12], y = i.car[13], hay = new Set<Via>(); for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const q of this.casillas.get(clave(x + a * L, y + b * L)) ?? []) hay.add(q); const l = [...hay].sort((a, b) => a.ancho - b.ancho); for (const q of l) raya(q.linea, Math.max(5, q.ancho * 1.5) + 3, '#1b1e23'); for (const q of l) raya(q.linea, Math.max(5, q.ancho * 1.5), q.ancho > 7.5 ? '#454b55' : '#343942');
  }
  private repartidas: Via[] | null = null; private casillas = new Map<string, Via[]>();

  /** La próxima esquina: cuánto falta, hacia dónde y qué calle es. */
  private aviso(i: FrameInput) {
    const t = this.pista, c = this.c, calles = t?.meta.streets ?? []; if (!t || calles.length < 2) return; const s = t.lap(i.sd[0]); let mejor = 1e9, cual = calles[0]; for (const q of calles) { let d = q.s0 - s; if (d < 5) d += t.length; if (d < mejor) { mejor = d; cual = q; } }
    let g = t.sample(cual.s0 + 25).heading; g -= t.sample(cual.s0 - 25).heading; g -= Math.round(g / (2 * Math.PI)) * 2 * Math.PI; if (Math.abs(g) > .2) this.giro = Math.sign(g); const lado = Math.abs(g) > .2 ? this.giro : 0;
    c.fillStyle = '#23262c'; c.beginPath(); c.roundRect(IZQ + 14, 14, 252, 60, 9); c.fill(); c.strokeStyle = c.fillStyle = '#f2f2f2'; c.lineWidth = 4.5; c.lineCap = 'butt'; c.lineJoin = 'miter'; const x = IZQ + 42; c.beginPath(); if (lado) { c.moveTo(x - 8 * lado, 60); c.lineTo(x - 8 * lado, 40); c.lineTo(x + 8 * lado, 40); } else { c.moveTo(x, 60); c.lineTo(x, 38); } c.stroke(); c.beginPath(); if (lado) { c.moveTo(x + 7 * lado, 30); c.lineTo(x + 19 * lado, 40); c.lineTo(x + 7 * lado, 50); } else { c.moveTo(x - 10, 39); c.lineTo(x, 26); c.lineTo(x + 10, 39); } c.fill();
    this.texto(mejor < 950 ? `${Math.max(10, Math.round(mejor / 10) * 10)} m` : `${(mejor / 1000).toFixed(1).replace('.', ',')} km`, IZQ + 78, 34, 21, '#f5f5f5'); this.texto(cual.name, IZQ + 78, 58, 15, '#aab0b8');
  }

  private coche(i: FrameInput, v: number) {
    const c = this.c, s = i.state!, x = IZQ / 2; c.fillStyle = '#15171b'; c.fillRect(0, 0, IZQ, ABAJO); this.texto(String(v), v > 99 ? x - 14 : x, 74, 74, '#f6f6f6', 'center'); this.texto('km/h', x, 112, 14, '#9aa0a8', 'center');
    [...'PRND'].forEach((q, k) => this.texto(q, 14 + k * 15, 20, 15, q === (s.gear > 0 ? 'D' : s.gear < 0 ? 'R' : 'N') ? '#f6f6f6' : '#5a5f67'));
    this.texto(`${Math.round(s.soc * 100)} %`, IZQ - 46, 20, 14, '#c8ccd2', 'right'); c.strokeStyle = '#c8ccd2'; c.lineWidth = 1.4; c.beginPath(); c.roundRect(IZQ - 41, 14, 26, 12, 3); c.stroke(); c.fillStyle = s.soc > .2 ? '#46c86e' : '#e8a13a'; c.fillRect(IZQ - 39, 16, 22 * s.soc, 8);
    // potencia: a la derecha lo que gasta, a la izquierda lo que recupera
    const p = Math.max(-1, Math.min(1, s.power / (s.power < 0 ? 90 : 320))); c.fillStyle = '#33373e'; c.fillRect(24, 128, IZQ - 48, 3); c.fillStyle = p < 0 ? '#46c86e' : '#d9dce0'; c.fillRect(p < 0 ? x + p * (x - 24) : x, 128, Math.abs(p) * (x - 24), 3);
    const q = this.pista?.street(i.sd[0]) as { limit?: number } | null | undefined, lim = q?.limit; if (lim) { c.fillStyle = '#f4f4f4'; c.beginPath(); c.arc(IZQ - 28, 76, 24, 0, 7); c.fill(); c.strokeStyle = '#d8232a'; c.lineWidth = 5; c.beginPath(); c.arc(IZQ - 28, 76, 21.5, 0, 7); c.stroke(); this.texto(String(lim), IZQ - 28, 77.5, 25, '#111', 'center', 700); }
    // el carril, con rayas que pasan, y el coche visto desde atrás
    c.strokeStyle = '#6a6f78'; c.lineWidth = 3; for (const l of [-1, 1]) { c.beginPath(); c.moveTo(x + l * 30, 156); c.lineTo(x + l * 94, ABAJO); c.setLineDash(l < 0 ? [26, 20] : []); c.lineDashOffset = -(i.sd[0] * 9) % 46; c.stroke(); } c.setLineDash([]);
    const y0 = 212, y1 = 356; c.fillStyle = '#0c0d0f'; c.beginPath(); c.ellipse(x, y1 - 4, 48, 9, 0, 0, 7); c.fill(); const chapa = c.createLinearGradient(0, y0, 0, y1); chapa.addColorStop(0, '#8d9096'); chapa.addColorStop(.45, '#dcdee1'); chapa.addColorStop(1, '#a4a7ac'); c.fillStyle = chapa;
    c.beginPath(); c.moveTo(x - 40, y1 - 8); c.quadraticCurveTo(x - 44, y0 + 70, x - 34, y0 + 46); c.quadraticCurveTo(x - 26, y0 + 4, x - 14, y0); c.lineTo(x + 14, y0); c.quadraticCurveTo(x + 26, y0 + 4, x + 34, y0 + 46); c.quadraticCurveTo(x + 44, y0 + 70, x + 40, y1 - 8); c.quadraticCurveTo(x + 38, y1, x + 28, y1); c.lineTo(x - 28, y1); c.quadraticCurveTo(x - 38, y1, x - 40, y1 - 8); c.fill();
    c.fillStyle = '#1b1d21'; c.beginPath(); c.moveTo(x - 27, y0 + 56); c.quadraticCurveTo(x - 22, y0 + 12, x - 14, y0 + 8); c.lineTo(x + 14, y0 + 8); c.quadraticCurveTo(x + 22, y0 + 12, x + 27, y0 + 56); c.quadraticCurveTo(x, y0 + 64, x - 27, y0 + 56); c.fill();
    c.strokeStyle = s.brakeLight > .1 ? '#ff3a34' : '#a5201e'; c.lineWidth = s.brakeLight > .1 ? 7 : 4; for (const l of [-1, 1]) { c.beginPath(); c.moveTo(x + l * 14, y1 - 54); c.lineTo(x + l * 37, y1 - 50); c.lineTo(x + l * 36, y1 - 40); c.stroke(); } c.fillStyle = '#d9dce0'; c.fillRect(x - 15, y1 - 34, 30, 8);
  }

  private barra() {
    const c = this.c, y = (ABAJO + H) / 2; c.fillStyle = '#08090b'; c.fillRect(0, ABAJO, W, H - ABAJO); this.texto('21,5°', 150, y, 24, '#e8e8e8', 'center'); this.texto('21,5°', W - 150, y, 24, '#e8e8e8', 'center');
    ['#2878eb', '#34b464', '#d74848', '#969aa0', '#ebaa32'].forEach((q, k) => { c.fillStyle = q; c.beginPath(); c.roundRect(W / 2 - 118 + k * 53, y - 12, 24, 24, 6); c.fill(); });
  }

  private texto(t: string, x: number, y: number, alto: number, color: string, lado: CanvasTextAlign = 'left', peso = alto > 40 ? 600 : 500) { const c = this.c; c.font = `${peso} ${alto}px ${LETRA}`; c.textAlign = lado; c.textBaseline = 'middle'; c.fillStyle = color; c.fillText(t, x, y); }
}
