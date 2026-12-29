import { DENTRO } from '../core/dentro';

/** Los wraps que da el servidor: la lista, siempre al día, y los dibujos ya descodificados para el coche. Lo cumple vite.config.ts en desarrollo (lee wraps.json), o un servidor de wraps aparte que no viene en esta copia. */
export interface Wrap { id: string; nombre: string; grupo: string; /** milisegundos de la última vez que cambió el PNG */ cambiado: number; nota?: number; /** por qué no vale, en palabras */ aviso?: string }

/** En una versión para la web los dibujos van dentro de la página o en ficheros con otro nombre: DENTRO dice dónde está cada uno. */
export { DENTRO }; const sitio = (u: string) => DENTRO ? DENTRO.url(u) : u;

/** Dibujos de 1024 × 1024 que se tienen a mano: 4 MB cada uno. */
const A_MANO = 12;

export class Wraps {
  lista: Wrap[] = []; /** dónde se sueltan los PNG */ carpeta = ''; /** ha llegado al menos una lista */ sabe = false; /** el servidor no contesta */ mudo = false;
  /** nuevos = no estaban la última vez; cambiados = el mismo wrap con otro dibujo */
  alCambiar: (nuevos: Wrap[], cambiados: Wrap[]) => void = () => {};
  private etiqueta = ''; private reloj = 0; private dibujos = new Map<string, Promise<ImageBitmap>>();
  constructor(private raiz = '/wraps/') {}

  /** Mira la lista cada poco: un PNG nuevo sale sin recargar nada. Si no ha cambiado, el servidor contesta con 20 bytes. */
  empieza(cada = 2500) { if (this.reloj) return; if (DENTRO) { void this.mira(); return; } const otra = () => { this.reloj = window.setTimeout(() => { void (document.hidden ? Promise.resolve() : this.mira()).then(otra); }, cada); }; void this.mira().then(otra); }
  para() { clearTimeout(this.reloj); this.reloj = 0; }
  async mira(): Promise<void> {
    try {
      const r = await fetch(this.raiz + 'lista.json', { cache: 'no-store', headers: this.etiqueta ? { 'If-None-Match': this.etiqueta } : {} }); this.mudo = false; if (r.status === 304) return; if (!r.ok) throw new Error(String(r.status));
      const o = await r.json() as { carpeta?: string; wraps: Wrap[] }, antes = new Map(this.lista.map(w => [w.id, w])), primera = !this.sabe; this.etiqueta = r.headers.get('ETag') ?? ''; this.carpeta = o.carpeta ?? ''; this.lista = o.wraps; this.sabe = true;
      this.alCambiar(primera ? [] : o.wraps.filter(w => !antes.has(w.id)), primera ? [] : o.wraps.filter(w => antes.has(w.id) && antes.get(w.id)!.cambiado !== w.cambiado));
    } catch { const antes = this.mudo; this.mudo = true; if (!antes) this.alCambiar([], []); }
  }
  de(id: string) { return this.lista.find(w => w.id === id) ?? null; }
  /** El coche ya pintado, sobre transparente. Sin wrap, del color de la chapa («#rrggbb»). */
  mini(w: Wrap | null, chapa = '#ebebeb') { return sitio(w ? `${this.raiz}mini/${w.id}.webp?v=${w.cambiado}` : `${this.raiz}mini/sin-wrap.webp?c=${chapa.slice(1)}`); }
  banda(w: Wrap) { return sitio(`${this.raiz}banda/${w.id}.webp?v=${w.cambiado}`); }
  /** El dibujo, sin premultiplicar y listo para la tarjeta. Se descodifica fuera del hilo del juego. */
  dibujo(w: Wrap): Promise<ImageBitmap> {
    const k = w.id + '@' + w.cambiado; let p = this.dibujos.get(k);
    if (!p) { p = fetch(`${this.raiz}imagen/${w.id}.png?v=${w.cambiado}`).then(r => { if (!r.ok) throw new Error(r.status + ' ' + w.id); return r.blob(); }).then(b => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })); p.catch(() => this.dibujos.delete(k)); }
    this.dibujos.delete(k); this.dibujos.set(k, p); for (const [q] of this.dibujos) { if (this.dibujos.size <= A_MANO) break; this.dibujos.delete(q); } return p;
  }
}
