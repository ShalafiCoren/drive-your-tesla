/**
 * Lo elegido lleva puesto el vinilo del coche: las letras grandes, la fila marcada y el color de los detalles salen del wrap que hay en ese momento. Sin wrap, de la pintura.
 * El dibujo llega como una banda (las puertas del lado izquierdo, 688 × 276) en la variable --banda; el color más vivo del dibujo, en --acento.
 */
import { h } from './dom';

/** Letras de vinilo de corte: contorno blanco y, dentro, el dibujo. Solo se visten cuando su dueño tiene el foco o la clase «puesto» (ui.css). */
export function letras(texto: string, clase = ''): HTMLSpanElement { const e = h('span', 'letras ' + clase, h('b', '', texto)); e.dataset.t = texto; return e; }
export function escribe(e: HTMLElement, texto: string) { if (e.dataset.t === texto) return; e.dataset.t = texto; e.firstElementChild!.textContent = texto; }

let turno = 0;
export async function viste(raiz: HTMLElement, banda: string | null, pintura: string) {
  const n = ++turno, s = raiz.style; if (!banda) { s.setProperty('--banda', `linear-gradient(100deg, ${pintura}, ${pintura})`); s.setProperty('--acento', legible(pintura)); raiz.classList.toggle('claro', luz(pintura) > .6); return; }
  const im = new Image(); im.src = banda; try { await im.decode(); } catch { return; } if (n !== turno) return; s.setProperty('--banda', `url("${im.src}")`); raiz.classList.remove('claro'); s.setProperty('--acento', acento(im));
}

const rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16) / 255), hex = (c: number[]) => '#' + c.map(v => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('');
const luz = (c: string) => { const [r, g, b] = rgb(c).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
/** El mismo tono, con luz bastante para verse sobre asfalto (contraste de 4,5 a 1 o más). */
function legible(c: string): string { let v = rgb(c); for (let i = 0; i < 40 && luz(hex(v)) < .26; i++) v = v.map(q => q + (1 - q) * .07); return hex(v); }
/** El color más vivo de la banda: el tono que más superficie y saturación junta. Un dibujo en gris da blanco. */
function acento(im: HTMLImageElement): string {
  const c = document.createElement('canvas'), W = 50, H = 25; c.width = W; c.height = H; const q = c.getContext('2d', { willReadFrequently: true })!; q.drawImage(im, 0, 0, W, H); const d = q.getImageData(0, 0, W, H).data, N = 24, peso = new Float64Array(N), suma = Array.from({ length: N }, () => [0, 0, 0]);
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue; const [r, g, b] = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255], M = Math.max(r, g, b), m = Math.min(r, g, b), s = M ? (M - m) / M : 0; if (s < .25 || M < .2) continue;
    const t = (M === r ? (g - b) / (M - m) + 6 : M === g ? (b - r) / (M - m) + 2 : (r - g) / (M - m) + 4) % 6, k = Math.floor(t / 6 * N) % N, w = s * s * M; peso[k] += w; suma[k][0] += r * w; suma[k][1] += g * w; suma[k][2] += b * w;
  }
  let k = 0; for (let i = 1; i < N; i++) if (peso[i] > peso[k]) k = i; return peso[k] < 12 ? '#e8ebee' : legible(hex(suma[k].map(v => v / peso[k])));
}
