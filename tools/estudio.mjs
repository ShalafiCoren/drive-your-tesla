// Estudio de pruebas: el servidor de Vite y UN solo Chrome sin ventana para todos los que trabajan en el juego.
// Se lanza como usuario normal, nunca como administrador:
//   node tools/estudio.mjs [--puerto 5198]
// (se cierra con GET /adios o a las 3 horas sin encargos)
//
//   GET  http://127.0.0.1:5198/estado
//   GET  http://127.0.0.1:5198/adios
//   POST http://127.0.0.1:5198/foto   { url: '/?film=270', out: 'C:/.../foto.png', w: 1280, h: 720, espera: 'window.__ready', plazo: 120, js: '...', pasos: [{ js, ms, espera, out, recorte }], sigue: false }
//       devuelve { bien, segundos, js, pasos, registro }. `js` se ejecuta cuando la página está lista y puede ser asíncrono; `sigue: true` deja la página abierta para el encargo siguiente, que entonces va sin `url`.
// Se le habla por HTTP, desde cualquier lenguaje.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const JUEGO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), CASA = JUEGO, arg = n => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : null; }, PUERTO = Number(arg('puerto') ?? 5198), WEB = 5199, FIJA = arg('base'), BASE = FIJA ?? `http://127.0.0.1:${WEB}`;       // --base http://127.0.0.1:N = fotos de un servidor que ya esta en pie (una version publicada), sin Vite
const CHROME = (process.env.ProgramFiles ?? 'C:/Program Files') + '/Google/Chrome/Application/chrome.exe', DORMIR = 45e3, ADIOS = 3 * 3600e3;
const BANDERAS = ['--force_high_performance_gpu', '--enable-unsafe-webgpu', '--enable-gpu', '--no-first-run', '--mute-audio', '--autoplay-policy=no-user-gesture-required', '--enable-webgpu-developer-features', '--disable-frame-rate-limit', '--disable-gpu-vsync'];
const di = (...a) => console.log(new Date().toTimeString().slice(0, 8), ...a), espera = ms => new Promise(r => setTimeout(r, ms));

const log = FIJA ? null : fs.openSync(path.join(CASA, 'registros', 'vite.log'), 'w');
const vite = FIJA ? { on() {}, kill() {}, exitCode: null } : spawn(process.execPath, [path.join(JUEGO, 'node_modules/vite/bin/vite.js'), '--port', String(WEB), '--strictPort', '--host', '127.0.0.1'], { cwd: JUEGO, windowsHide: true, stdio: ['ignore', log, log] });
vite.on('exit', c => { di('vite se ha cerrado', c); });
/** Vite tarda en arrancar cuando el ordenador va cargado (29 s medidos): la primera foto espera. */
const listo = (async () => { for (let k = 0; k < 240; k++) { try { if ((await fetch(BASE + '/')).ok) return; } catch { /* todavia no */ } await new Promise(r => setTimeout(r, 500)); } })();

let nav = null, pagina = null, registro = [], ultimo = Date.now(), hechos = 0, cola = Promise.resolve();
async function navegador() { if (nav?.connected) return nav; nav = await puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 600e3, args: BANDERAS }); nav.on('disconnected', () => { nav = pagina = null; }); return nav; }
/** Una promesa que no puede quedarse colgada: tras un reinicio de la tarjeta, Chrome deja de contestar y no avisa. */
const conPlazo = (p, ms, que) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`${que}: ${Math.round(ms / 1000)} s sin contestar`)), ms); })]).finally(() => clearTimeout(t)); };
async function duerme(motivo = 'nadie lo usa') { const n = nav; nav = pagina = null; if (n) { const hijo = n.process(); await conPlazo(n.close(), 8e3, 'cerrar Chrome').catch(() => { hijo?.kill(); }); di('Chrome cerrado: ' + motivo); } }
const dentro = p => { const r = path.resolve(p); if (!r.toLowerCase().startsWith(CASA.toLowerCase() + path.sep)) throw new Error('fuera de la carpeta del juego: ' + r); return r; };

async function lista(p, expr, plazo) {
  const t0 = Date.now(); for (;;) { const [ok, mal] = await p.evaluate(e => [!!(0, eval)(e), window.__fail ?? ''], expr).catch(() => [false, '']); if (ok) return; if (mal) throw new Error('la página falla: ' + String(mal).slice(0, 1500)); if (Date.now() - t0 > plazo * 1000) throw new Error('se acaba el plazo esperando ' + expr); await espera(60); }
}
async function tira(p, out, recorte) { const f = dentro(out); fs.mkdirSync(path.dirname(f), { recursive: true }); await p.screenshot({ path: f, ...(recorte ? { clip: recorte } : {}), ...(/\.jpe?g$/i.test(f) ? { type: 'jpeg', quality: 92 } : {}) }); return f; }
async function encargo(q) {
  await listo; const t0 = Date.now(), n = await navegador(), w = q.w ?? 1280, h = q.h ?? 720, plazo = q.plazo ?? 150; let p = pagina;
  if (q.url) {
    if (p) await p.close().catch(() => {}); p = pagina = await n.newPage(); if (FIJA) await p.setBypassCSP(true); registro = []; const mia = registro;
    p.on('console', m => { if (mia.length < 200 && (m.type() !== 'debug')) mia.push(`${m.type()}: ${m.text()}`.slice(0, 1200)); }); p.on('pageerror', e => mia.push('error: ' + String(e?.stack ?? e).slice(0, 1500))); p.on('response', r => { if (r.status() >= 400 && !/favicon/.test(r.url())) mia.push(`${r.status()} ${r.url()}`); });
    await p.setViewport({ width: w, height: h, deviceScaleFactor: q.dpr ?? 1 }); const url = new URL(q.url, BASE); if (url.origin !== BASE) throw new Error('solo páginas de ' + BASE); await p.goto(url.href, { waitUntil: 'domcontentloaded', timeout: plazo * 1000 });
  } else if (!p) throw new Error('no hay ninguna página abierta: hace falta url'); else if (q.w) await p.setViewport({ width: w, height: h, deviceScaleFactor: q.dpr ?? 1 });
  const r = { bien: true, pasos: [] }; if (q.url || q.espera) await lista(p, q.espera ?? 'window.__ready===true', plazo); if (q.js) r.js = await p.evaluate(e => (0, eval)(`(async()=>{${/\breturn\b/.test(e) ? e : 'return (' + e + ')'}})()`), q.js); if (q.ms) await espera(q.ms); if (q.out) r.out = await tira(p, q.out, q.recorte);
  for (const k of q.pasos ?? []) { const o = {}; if (k.js) o.js = await p.evaluate(e => (0, eval)(`(async()=>{${/\breturn\b/.test(e) ? e : 'return (' + e + ')'}})()`), k.js); if (k.espera) await lista(p, k.espera, k.plazo ?? plazo); if (k.ms) await espera(k.ms); if (k.out) o.out = await tira(p, k.out, k.recorte); r.pasos.push(o); }
  if (!q.sigue) { await p.close().catch(() => {}); pagina = null; } r.segundos = (Date.now() - t0) / 1000; return r;
}

const servidor = http.createServer((req, res) => {
  const fin = (c, o) => { res.writeHead(c, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); }; ultimo = Date.now();
  if (req.url === '/estado') return fin(200, { hechos, chrome: !!nav, pid: process.pid, vite: vite.exitCode === null, web: BASE });
  if (req.url === '/adios') { fin(200, { adios: true }); return cierra(); }
  if (req.method !== 'POST' || req.url !== '/foto' || req.headers.origin) return fin(404, { bien: false, error: 'no existe' });
  let b = ''; req.on('data', d => { b += d; if (b.length > 4e6) req.destroy(); }); req.on('end', () => { cola = cola.then(async () => { let q; try { q = JSON.parse(b); const r = await conPlazo(encargo(q), ((q.plazo ?? 150) + 60 + (q.pasos ?? []).reduce((s, k) => s + 25 + (k.ms ?? 0) / 1000, 0)) * 1000, 'el encargo'); hechos++; fin(200, { ...r, registro }); } catch (e) { di('fallo', String(e).slice(0, 300)); const mia = registro; if (pagina && !q?.sigue) { if (q?.out) await conPlazo(tira(pagina, q.out), 15e3, 'la foto').catch(() => {}); await conPlazo(pagina?.close() ?? Promise.resolve(), 5e3, 'cerrar la página').catch(() => {}); pagina = null; } fin(200, { bien: false, error: String(e?.message ?? e).slice(0, 2500), registro: mia }); if (/Instance reference|device lost|DEVICE_|sin contestar|Target closed|Protocol error/i.test(String(e) + mia.join(' '))) await duerme('la tarjeta se reinició o Chrome no contesta; el siguiente encargo abre otro'); } ultimo = Date.now(); }); });
});
let cerrando = false; async function cierra() { if (cerrando) return; cerrando = true; await duerme(); vite.kill(); servidor.close(); di('adiós'); setTimeout(() => process.exit(0), 300); }
servidor.listen(PUERTO, '127.0.0.1', () => di('estudio en', PUERTO, 'juego en', BASE)); servidor.on('error', e => { di(String(e)); vite.kill(); process.exit(1); });
setInterval(() => { const q = Date.now() - ultimo; if (nav && q > DORMIR && !pagina) duerme(); else if (nav && q > 5 * 60e3) duerme(); if (q > ADIOS) cierra(); }, 5000);
