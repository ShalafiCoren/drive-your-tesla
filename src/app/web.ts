/**
 * Los datos cuando el juego está en una web. La página trae la lista (DENTRO.web.datos): cada dato, en uno o varios ficheros con su huella en el nombre.
 *
 *   antes de salir    lo que hace falta para conducir, todo a la vez y contado en megas de verdad
 *   después           lo demás (la forma de quien conduce, el sonido de los golpes), con dos descargas a la vez como mucho y sin prisa, mientras se juega. Ninguna textura: esas, todas antes de salir
 *   por el camino     en el barrio, el mapa que viene: se pide según anda el coche (barrio/barrio.ts) y pasa por delante de lo demás. Primero el suelo que se pisa
 *
 * Un corte no rompe nada: cada trozo sigue por donde iba y lo intenta hasta que vuelva la red. Aquí no se guarda nada: de una visita a otra los ficheros los recuerda el navegador, que puede hacerlo sin preguntar porque el nombre cambia si cambia el contenido.
 */
import { Loader } from '../core/loader';
import { DENTRO, type Dato } from '../core/dentro';
import { MUNDO } from '../render/mundo';

/** la carpeta de los datos del barrio; en la carrera no hay */
const SUYO = MUNDO.libre ? 'barrio/' : '';
/** descargas a la vez: antes de salir, después, y las del mapa que viene */
const ANTES = 6, DESPUES = 2, CAMINO = 5;
/** milisegundos sin que llegue ni un byte: esa conexión está muerta aunque nadie lo diga */
const CALLADA = 15e3;
class Falta extends Error {}
const megas = (n: number) => (n / 1e6).toFixed(0);

export class Web extends Loader {
  /** bytes que han llegado en total, también lo de después */ bajado = 0;
  private w = DENTRO!.web!; private datos = new Map<string, Dato>(); private vienen = new Map<string, Promise<Uint8Array>>(); private colas: (() => Promise<void>)[][] = [[], [], [], []]; private van = 0; private salido = false; private suma = 0; private toca = 0; private lenta = false; private cortes = new Set<string>(); private ultimo = '';
  constructor(base = 'assets/') { super(base); for (const [k, q] of Object.entries(this.w.datos)) { const p = this.corto(k); if (!p) continue; this.datos.set(p, q); if (!q.d) this.toca += q.b; } }
  /** Lo del juego, sin su carpeta; lo del barrio, con una barra delante. Los wraps los trae la página. */ private corto(k: string) { return k.startsWith(this.base) ? k.slice(this.base.length) : SUYO && k.startsWith(SUYO) ? '/' + k : ''; }
  /** En qué cola va: 0 antes de salir; después, 1 el suelo que se pisa, 2 el mapa que viene, 3 lo demás. */
  private prisa(path: string, q: Dato) { return !q.d ? 0 : !SUYO || path[0] !== '/' ? 3 : !this.salido ? 0 : /^\/\w+\/suelo\//.test(path) ? 1 : /^\/\w+\/(teselas|cosas|orto|anillo)/.test(path) ? 2 : 3; }

  /** La lista ya está aquí: se pide todo lo de antes de salir, en su orden. */
  override async init() { this.w.bytes = k => this.bytes(this.corto(k)); setTimeout(() => { this.lenta = true; }, 400); for (const [k, q] of this.datos) if (!q.d) void this.bytes(k).catch(() => { /* quien lo pida se entera */ }); }
  override get total() { return this.toca; }
  /** ¿Se está bajando algo? Lo que ya tenía el navegador llega en un suspiro y no cuenta. */
  get online() { return this.lenta && this.suma < this.toca; }
  get note() { return this.cortes.size ? navigator.onLine === false ? 'No hay conexión. Sigo en cuanto vuelva' : 'Se ha cortado. Lo vuelvo a intentar' : this.online ? `${megas(this.suma)} de ${megas(this.toca)} MB` : ''; }
  /** no hay copias viejas que tirar */ async tidy() { /* de eso se encarga el navegador */ }

  override bytes(path: string): Promise<Uint8Array> {
    const q = this.datos.get(path); if (!q) { const k = path[0] === '/' ? path.slice(1) : this.base + path; DENTRO!.faltan.push(k); return Promise.reject(new Error('404 ' + k)); }
    let p = this.vienen.get(path); if (!p) { p = this.trae(path, q); this.vienen.set(path, p); const fuera = () => { if (this.salido) this.vienen.delete(path); }; p.then(fuera, fuera); } return p;
  }
  /** Se puede conducir: lo guardado se olvida y empieza a llegar lo que podía esperar. */
  override release() { super.release(); this.vienen.clear(); this.salido = true; this.anda(); }

  private async trae(path: string, q: Dato): Promise<Uint8Array> {
    const out = new Uint8Array(q.b), lleva = q.t.map(() => 0); let antes = 0; await Promise.all(q.t.map((u, i) => { const a = out.subarray(i * this.w.parte, Math.min((i + 1) * this.w.parte, q.b)); return this.turno(this.prisa(path, q), () => this.trozo(u, a, !!q.d, n => { lleva[i] = n; const s = lleva.reduce((x, y) => x + y); this.bajado += s - antes; if (!q.d) { this.suma += s - antes; this.ultimo = path; this.onProgress(this.suma / this.toca, path); } antes = s; })); })); return out;
  }
  // ---------------------------------------------------------------- turnos
  private turno(cola: number, f: () => Promise<void>): Promise<void> { return new Promise((ok, mal) => { this.colas[cola].push(() => f().then(ok, mal)); this.anda(); }); }
  private anda() { for (;;) { const [a, b, c, d] = this.colas, f = a.length ? this.van < ANTES ? a.shift() : undefined : !this.salido ? undefined : b.length || c.length ? this.van < CAMINO ? b.shift() ?? c.shift() : undefined : this.van < DESPUES ? d.shift() : undefined; if (!f) return; this.van++; void f().finally(() => { this.van--; this.anda(); }); } }

  // ---------------------------------------------------------------- un fichero
  private async trozo(u: string, out: Uint8Array, tarde: boolean, cuenta: (n: number) => void) {
    // seguido: veces que pedir la otra mitad no ha dado nada. Hay servidores que la mandan comprimida aunque se les diga que no, y el navegador la tira: entonces se pide entero, y lo que había no se olvida hasta que empieza a llegar
    let n = 0, fallos = 0, deNuevas = false, seguido = 0; for (;;) {
      const mitad = n > 0 && seguido < 2; let contesta = false;
      const para = new AbortController(); let reloj = 0; const vive = () => { clearTimeout(reloj); reloj = window.setTimeout(() => para.abort(new Error('no llega nada')), CALLADA); };
      try {
        vive(); const r = await this.w.red(u, { signal: para.signal, priority: tarde ? 'low' : 'auto', cache: deNuevas ? 'reload' : 'default', ...(mitad ? { headers: { Range: `bytes=${n}-` } } : {}) }); contesta = true; if (r.status === 404 || r.status === 410) throw new Falta(u); if (!r.ok) throw new Error(`${r.status} ${u}`);
        if (n && !(mitad && r.status === 206 && r.headers.get('Content-Range')?.startsWith(`bytes ${n}-`))) { n = 0; cuenta(0); }      // este servidor no sabe seguir por la mitad: desde el principio
        const s = r.body!.getReader(); for (;;) { const { done, value } = await s.read(); if (done) break; if (n + value.length > out.length) throw new Error(`más de ${out.length} bytes: ${u}`); out.set(value, n); n += value.length; fallos = 0; if (this.cortes.delete(u)) this.avisa(); cuenta(n); vive(); }
        if (n !== out.length) throw new Error(`${n} de ${out.length} bytes: ${u}`); return;
      } catch (e) {
        if (mitad && !contesta) seguido++;
        if (e instanceof Falta) return this.otraVersion(u); if (n >= out.length || /^Error: más de/.test(String(e))) { n = 0; cuenta(0); deNuevas = true; }      // lo que ha llegado no era el fichero
        if (++fallos > 1 || navigator.onLine === false) { if (!tarde) this.cortes.add(u); this.avisa(); } await this.espera(Math.min(15e3, 400 * 2 ** Math.min(fallos, 6)));
      } finally { clearTimeout(reloj); }
    }
  }
  private avisa() { if (!this.salido) this.onProgress(this.suma / this.toca, this.ultimo); }
  /** Ese rato, o hasta que el navegador diga que vuelve a haber red. */
  private espera(ms: number) { return new Promise<void>(ok => { const ya = () => { clearTimeout(t); removeEventListener('online', ya); ok(); }, t = setTimeout(ya, ms); addEventListener('online', ya); }); }
  /** El fichero ya no está: han publicado otra versión y esta página es la de antes. Se carga otra vez, una sola vez. */
  private otraVersion(u: string): Promise<void> { if ((performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type !== 'reload' && !this.salido) { location.reload(); return new Promise(() => { /* la página se va */ }); } DENTRO!.faltan.push(u); return Promise.reject(new Error(`404 ${u}`)); }
}
