import { defineConfig, type Plugin } from 'vite';
import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';

/** During development the data files change all the time: look at the disk for every request, answer 404 when they are missing and 304 when the browser has the same version already. */
const assets = (): Plugin => ({
  name: 'assets', configureServer(server) {
    const root = path.resolve(server.config.root, 'public/assets'), types: Record<string, string> = { '.json': 'application/json', '.avif': 'image/avif', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.svg': 'image/svg+xml' };
    server.middlewares.use('/assets', (req, res) => {
      const f = path.join(root, decodeURIComponent((req.url ?? '').split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.statusCode = 404; res.end(); return; }
      const st = fs.statSync(f), tag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`; res.setHeader('Cache-Control', 'no-cache'); res.setHeader('ETag', tag);
      if (req.headers['if-none-match'] === tag) { res.statusCode = 304; res.end(); return; }
      res.setHeader('Content-Type', types[path.extname(f)] ?? 'application/octet-stream'); res.setHeader('Content-Length', st.size); fs.createReadStream(f).pipe(res);
    });
  },
});

/** Los wraps durante el desarrollo. Con un servidor de wraps aparte (la variable WRAPS_SERVIDOR, o servidor/servidor.py dentro de esta carpeta; no viene en esta copia), se levanta la primera vez que alguien los pide, en un puerto libre, y se cierra solo cuando se cierra Vite.
 *  Sin él, los da wrapsAqui(): la misma lista, y el PNG tal cual donde el servidor daría la miniatura del coche ya pintado. */
const wraps = (): Plugin => ({
  name: 'wraps', configureServer(server) {
    const guion = path.resolve(server.config.root, process.env.WRAPS_SERVIDOR ?? 'servidor/servidor.py');
    if (!fs.existsSync(guion)) { server.middlewares.use('/wraps', wrapsAqui(server.config.root)); return; }
    let puerto: Promise<number> | null = null;
    const levanta = () => new Promise<number>((si, no) => {
      const p = spawn('python', ['-I', guion, '--solo-wraps', '--puerto', '0', '--padre', String(process.pid)], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
      p.stdout.once('data', (b: Buffer) => { try { si(JSON.parse(String(b).split('\n')[0]).puerto); } catch (e) { no(e); } }); p.once('error', no); p.once('exit', () => { puerto = null; no(new Error('el servidor de wraps se ha cerrado')); });
    });
    server.middlewares.use('/wraps', async (req, res) => {
      const mal = () => { if (!res.headersSent) res.statusCode = 502; res.end(); };
      try {
        const port = await (puerto ??= levanta()), q = http.request({ host: '127.0.0.1', port, path: '/wraps' + req.url, method: req.method, headers: { ...req.headers, host: '127.0.0.1:' + port } }, r => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); });
        q.on('error', mal); req.pipe(q);
      } catch (e) { puerto = null; console.warn('wraps:', String(e)); mal(); }
    });
  },
});

/** Lo justo del contrato de src/ui/wraps.ts, sin programas aparte. Las carpetas salen de wraps.json (rutas desde esta carpeta) y cada PNG es un wrap.
 *  /mini y /banda dan el PNG tal cual, como hace el servidor cuando no tiene con qué pintar; el coche sin wrap es un punto transparente. */
const wrapsAqui = (root: string) => {
  const ficha = path.join(root, 'wraps.json'), PUNTO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGBgAAAABQABeqhXUAAAAABJRU5ErkJggg==', 'base64'), sabido = new Map<string, { mt: number; aviso: string }>();
  const clave = (s: string) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'wrap';
  /** Por qué no vale un PNG, en palabras; '' si vale. Mira la cabecera, como el servidor sin sus librerías de imagen. */
  const mira = (f: string, mt: number) => {
    const s = sabido.get(f); if (s && s.mt === mt) return s.aviso; let aviso = '';
    try { const b = fs.readFileSync(f); if (b.length < 33 || b.readUInt32BE(0) !== 0x89504e47) aviso = 'No es un PNG: ábrelo en tu programa de dibujo y expórtalo como PNG.'; else { const an = b.readUInt32BE(16), al = b.readUInt32BE(20), tipo = b[25]; if (an !== 1024 || al !== 1024) aviso = `Mide ${an} × ${al} y tiene que medir 1024 × 1024.`; else if (tipo !== 4 && tipo !== 6 && !b.subarray(0, 4096).includes('tRNS')) aviso = 'No tiene transparencia: lo que no es vinilo tiene que ir transparente.'; } } catch { aviso = 'Está roto o a medio copiar.'; }
    sabido.set(f, { mt, aviso }); return aviso;
  };
  const lista = () => {
    let c: { carpetas?: { ruta: string; grupo?: string; tuyos?: boolean }[]; notas?: Record<string, number>; nombres?: Record<string, string> } = {}; try { c = JSON.parse(fs.readFileSync(ficha, 'utf8')); } catch { /* sin wraps.json no hay wraps */ }
    const L: { id: string; nombre: string; grupo: string; cambiado: number; nota?: number; aviso?: string; f: string }[] = [], ids = new Set<string>(); let carpeta = '';
    for (const k of c.carpetas ?? []) {
      const d = path.resolve(root, k.ruta); if (k.tuyos && !carpeta) carpeta = d; let pngs: string[]; try { pngs = fs.readdirSync(d).filter(n => /\.png$/i.test(n)).sort(); } catch { continue; }
      for (const n of pngs) {
        const f = path.join(d, n), base = n.slice(0, -4), mt = Math.round(fs.statSync(f).mtimeMs), aviso = mira(f, mt), nota = c.notas?.[base]; let id = clave(base); for (let i = 2; ids.has(id); i++) id = `${clave(base)}-${i}`; ids.add(id);
        L.push({ id, nombre: c.nombres?.[base] ?? base, grupo: k.grupo ?? '', cambiado: mt, ...(nota ? { nota } : {}), ...(aviso ? { aviso } : {}), f });
      }
    }
    return { carpeta, L };
  };
  return (req: http.IncomingMessage, res: http.ServerResponse) => {
    const u = decodeURIComponent((req.url ?? '').split('?')[0]), { carpeta, L } = lista(), manda = (tipo: string, b: Buffer) => { res.setHeader('Content-Type', tipo); res.setHeader('Cache-Control', 'no-cache'); res.setHeader('Content-Length', b.length); res.end(b); };
    if (u === '/lista.json') { const b = Buffer.from(JSON.stringify({ carpeta, wraps: L.map(({ f: _f, ...w }) => w) })), tag = `"${crypto.createHash('sha1').update(b).digest('hex').slice(0, 16)}"`; res.setHeader('ETag', tag); if (req.headers['if-none-match'] === tag) { res.statusCode = 304; res.end(); return; } manda('application/json', b); return; }
    const m = /^\/(imagen|mini|banda)\/([a-z0-9-]{1,70})\.(png|webp)$/.exec(u); if (m && m[1] === 'mini' && m[2] === 'sin-wrap') { manda('image/png', PUNTO); return; }
    const w = m ? L.find(q => q.id === m[2]) : undefined; if (!w) { res.statusCode = 404; res.end(); return; }
    fs.readFile(w.f, (e, b) => { if (e) { res.statusCode = 500; res.end(); return; } manda('image/png', b); });
  };
};

/** El barrio, solo en desarrollo: /barrio/ da las teselas y /barrio/datos/ el mapa, de la carpeta BARRIO_DIR (por defecto, datos-barrio dentro de esta; no viene en esta copia). No entra nunca en lo que se compila. */
const barrio = (): Plugin => ({
  name: 'barrio', configureServer(server) {
    const casa = path.resolve(server.config.root, process.env.BARRIO_DIR ?? 'datos-barrio'), tipos: Record<string, string> = { '.json': 'application/json', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
    server.middlewares.use('/barrio', (req, res, next) => {
      const u = decodeURIComponent((req.url ?? '').split('?')[0]); if (u === '' || u === '/' || /^\/?\./.test(u)) return next(); const f = path.join(casa, u.startsWith('/datos/') ? '' : u.startsWith('/orto/') ? 'datos' : 'mundo', u);
      if (!f.startsWith(casa) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.statusCode = 404; res.end(); return; } const st = fs.statSync(f), tag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`; res.setHeader('Cache-Control', 'no-cache'); res.setHeader('ETag', tag);
      if (req.headers['if-none-match'] === tag) { res.statusCode = 304; res.end(); return; } res.setHeader('Content-Type', tipos[path.extname(f)] ?? 'application/octet-stream'); fs.readFile(f, (e, b) => { if (e) { res.statusCode = 500; res.end(); return; } res.setHeader('Content-Length', b.length); res.end(b); });      // de una vez: a medias, el fichero se quedaba cogido si la página se cerraba, y nadie podía rehacerlo
    });
  },
});

/** During development a drive must not be thrown away, and no error window may lie over it, because somebody edits another file: the page gets no live connection to the server, only the two functions that put its style sheets in. */
const quiet = (): Plugin => ({
  name: 'quiet', configureServer(server) { server.middlewares.use('/@vite/client', (_req, res) => { res.setHeader('Content-Type', 'text/javascript'); res.setHeader('Cache-Control', 'no-cache'); res.end(CLIENT); }); },
});
const CLIENT = `const all = new Map(), none = () => {};
export function updateStyle(id, css) { let s = all.get(id); if (!s) { s = document.createElement('style'); s.dataset.viteDevId = id; document.head.append(s); all.set(id, s); } s.textContent = css; }
export function removeStyle(id) { all.get(id)?.remove(); all.delete(id); }
export const createHotContext = () => new Proxy({ data: {} }, { get: (t, k) => t[k] ?? none }), injectQuery = (url, q) => url + (url.includes('?') ? '&' : '?') + q;
export class ErrorOverlay extends HTMLElement {}`;

export default defineConfig({
  base: './',
  plugins: [quiet(), assets(), wraps(), barrio()],
  server: { port: 5199, strictPort: true, hmr: false, ws: false, watch: { ignored: ['**/public/assets/**', '**/shots/**', '**/pipeline/**', '**/ref/**', '**/docs/**'] } },
  build: { target: 'es2023', chunkSizeWarningLimit: 4000, assetsDir: 'code' },
});
