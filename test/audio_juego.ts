/** El sonido del juego de verdad, sin imagen ni navegador: la simulación conduce, el sintetizador escucha y sale un fichero, mucho más deprisa que el tiempo real. No suena nada.
 *
 *   node test/audio_juego.ts salida.wav [seconds=30] [from=salida|menu|paseo|300] [auto=1] [cam=chase|ras|bonnet|trackside|free|cockpit] [keys=ArrowUp:5-12,ArrowLeft:9-9.4,KeyC:20] [version=performance] [accel=insana] [ritmo=paseo] [agua=.35] [replay=20] [master=.8 engine=1 effects=1] [fps=60] [jitter=0] [vueltas=3] [calle=1] [lento=15] [log=curvas.json]
 *
 * from: la salida con sus semáforos, el menú, un paseo libre, o metros por el circuito. auto = conduce el ordenador. replay = desde ese segundo se ve la repetición.
 * calle=0: sin público, terrazas ni coches de al lado. lento = conduce el ordenador, a esos km/h como mucho.
 * contra=farola,coche,muro,valla,arbol,mueble,fachada v=40: cada 4 s el coche sale lanzado de frente contra una cosa de esas. */
// @ts-nocheck – corre en Node, y el proyecto no lleva los tipos de Node
import fs from 'node:fs';
import path from 'node:path';
import { parsePack } from '../src/core/pack.ts';
import { Game } from '../src/game/partida.ts';
import { DEFAULT_SETTINGS } from '../src/types.ts';
import { Track } from '../src/world/track.ts';
import { PACE, PASEO, Plan } from '../src/physics/ai.ts';
import { horaDe } from '../src/audio/calle.ts';
import { BEEPS, C, Controls, Ears } from '../src/audio/controls.ts';
import { BLOCK, Rand, SR } from '../src/audio/dsp.ts';
import { BEHIND, heardFrom, Signals } from '../src/audio/signals.ts';
import { Synth } from '../src/audio/synth.ts';
import { barrio, CLIPS, wav } from './audio_lib.ts';

const assets = path.join(import.meta.dirname, '../public/assets/'), ACTION = { KeyC: 'camera', KeyR: 'reset', KeyP: 'pause', Enter: 'restart' }; let track = null;
export const circuito = async () => track ??= await Track.from(parsePack(new Uint8Array(fs.readFileSync(assets + 'ciudad/circuito.pack'))));

export async function partida(o) {
  await circuito(); const film = track.film; if (o.agua !== undefined) track.film = Number(o.agua) / 1000;
  const game = new Game(track, { ...DEFAULT_SETTINGS, ...(o.version ? { version: o.version } : {}), ...(o.accel ? { accel: o.accel } : {}) }), synth = new Synth({ clips: CLIPS }), M = new Controls(), ears = new Ears(), señales = new Signals(), rnd = new Rand(9), alto = Number(o.master ?? .8); game.counts = false; M.use(track); if (String(o.calle) !== '0') M.gente(await barrio()); M.volumes = [alto, Number(o.engine ?? 1), Number(o.effects ?? 1)]; if (o.ritmo === 'paseo' || o.lento) game.ai.plan = new Plan(track, o.lento ? { ...(o.lento > 40 ? PACE : PASEO), top: Number(o.lento) / 3.6, limit: false } : PASEO, Infinity, game.body);
  if (o.from === 'menu') game.toMenu(); else if (o.from === 'paseo') game.paseo(); else if (o.from && o.from !== 'salida') { game.demo(Number(o.from)); game.auto = String(o.auto) !== '0'; } else if (String(o.auto) === '1') { game.start(Number(o.vueltas ?? 3)); game.auto = true; } else game.start(Number(o.vueltas ?? 3)); if (o.cam) game.camera = game.menuCamera = o.cam;
  const plan = []; for (const s of (o.keys ?? '').split(',').filter(Boolean)) { const [code, when = '0'] = s.split(':'), [a, b] = when.split('-').map(Number); plan.push({ t: a, code, down: true }, { t: b ?? a + .08, code, down: false }); } plan.sort((a, b) => a.t - b.t);
  /** Pone el coche a 15 m de una cosa de esa clase que esté junto a la calzada, mirando hacia ella. */
  const metas = (o.contra ?? '').split(',').filter(Boolean); let meta = 0; if (metas.length) { game.demo(300); game.auto = false; }
  const lanza = (que, v) => { const cosas = track.solids.filter(q => q.type === que).map(q => [q.x, q.y]).concat(track.walls.filter(w => w.kind === que).map(w => [(w.x0 + w.x1) / 2, (w.y0 + w.y1) / 2])).map(([x, y]) => track.project(x, y)).filter(p => Math.abs(p.d) < 13 && p.s > 60 && p.s < track.length - 60).sort((a, b) => Math.abs(a.d) - Math.abs(b.d)), p = cosas[Math.min(3, cosas.length - 1)]; game.body.place(p.s - 15, 0, Math.atan2(p.d, 15), v / 3.6); game.cams.jump(); };
  const seconds = Number(o.seconds ?? 30), fps = Number(o.fps ?? 60), n = Math.ceil(seconds * SR / BLOCK) * BLOCK, L = new Float32Array(n), R = new Float32Array(n), l = new Float32Array(BLOCK), r = new Float32Array(BLOCK), log = { t: [], v: [], s: [], par: [], cam: [], fase: [], limite: [], gente: [], sucesos: [], pitidos: [], cuenta: {} }; let frame = 0, next = 0, last = 0, held = false, paused = false, time = 0, peor = 0, suma = 0, repite = false;
  for (let i = 0; i < n; i += BLOCK) {
    const now = i / SR; if (now >= next) {
      const dt = Math.max(now - last, 1 / fps * .3); last = now; frame++; if (meta < metas.length && now >= meta * 4) lanza(metas[meta++], Number(o.v ?? 40)); next = frame / fps + Number(o.jitter ?? 0) * rnd.next();
      while (plan.length && plan[0].t <= now) { const p = plan.shift(); if (p.down) { game.input.down.add(p.code); if (ACTION[p.code]) game.input.queue.push(ACTION[p.code]); } else game.input.down.delete(p.code); } if (o.replay && now > Number(o.replay) && !repite) { repite = true; game.pause(); game.replay(); }
      game.update(dt); const c = game.car, v = game.view, hud = game.hud, stop = hud.phase === 'pause' || game.flow === 0, mode = heardFrom(v), beeps = señales.next(game.salida, hud);
      // lo mismo que src/app/sound.ts y GameAudio.update
      if (stop !== paused) { paused = stop; synth.pause(stop); M.reset(); }
      if (!stop) { if (v.cut) ears.look(mode, v.matrix, c, 0); M.volumes[0] = alto * (BEHIND[hud.phase] ?? 1); horaDe(game, now, M.hora); M.update(c, game.events, game.weather, ears.look(mode, v.matrix, c, dt), dt, null); time += dt * M.rate; if (M.still !== held) { held = M.still; synth.pause(held); } if (!held) synth.post(M.row, M.events, time); for (let k = 0; k < M.events.length; k += 4) log.sucesos.push([+now.toFixed(2), ...M.events.slice(k, k + 4).map(q => +q.toFixed(2))]); M.events.length = 0; }
      for (const k of beeps) { log.pitidos.push([+now.toFixed(2), k]); if (!stop) synth.beep(BEEPS[k]); } for (const e of game.events) log.cuenta[e.type] = (log.cuenta[e.type] ?? 0) + 1;
      if (frame % 6 === 0) { log.t.push(+now.toFixed(2)); log.v.push(+(c.speed * 3.6).toFixed(1)); log.s.push(+c.s.toFixed(1)); log.par.push(+c.driveR.toFixed(2)); log.cam.push(v.mode); log.fase.push(hud.phase); log.limite.push(+Math.max(...M.row.slice(C.limit, C.limit + 4)).toFixed(2)); log.gente.push([...M.row.slice(C.gente, C.size)].map(q => +q.toFixed(4))); }
    }
    const a = performance.now(); synth.render(l, r); const b = performance.now() - a; suma += b; if (now > 1) peor = Math.max(peor, b); L.set(l, i); R.set(r, i);
  }
  track.film = film; let rotas = 0, pico = 0, salto = 0; for (let i = 1; i < n; i++) { if (!Number.isFinite(L[i]) || !Number.isFinite(R[i])) rotas++; pico = Math.max(pico, Math.abs(L[i]), Math.abs(R[i])); salto = Math.max(salto, Math.abs(L[i] - L[i - 1])); }
  return { L, R, log, pico, salto, rotas, carga: suma / seconds / 10, peor, v: game.car.speed * 3.6, s: game.car.s };
}

if (process.argv[1]?.endsWith('audio_juego.ts')) {
  const o = Object.fromEntries(process.argv.slice(3).map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)])), q = await partida(o); wav(process.argv[2], q.L, q.R); if (o.log) fs.writeFileSync(o.log, JSON.stringify(q.log));
  console.log(`${path.basename(process.argv[2])}: ${o.seconds ?? 30} s, pico ${q.pico.toFixed(3)}, salto mayor ${q.salto.toFixed(3)}, muestras rotas ${q.rotas}; acaba a ${q.v.toFixed(0)} km/h en s ${q.s.toFixed(0)}; sucesos ${JSON.stringify(q.log.cuenta)}; señales ${q.log.pitidos.map(p => p.join(' ')).join(', ')}; ${q.carga.toFixed(1)} % de un núcleo, bloque más largo ${q.peor.toFixed(2)} ms de 2,67`);
}
