/** Entre el juego y src/audio: dónde están los oídos, qué señales tocan y cuándo hay que callar. */
import type { HudState, Phase, Settings } from '../types';
import { BEHIND, Ears, GameAudio, heardFrom, type Hora, horaDe, Signals } from '../audio/index';
import type { Loader } from '../core/loader';
import type { Track } from '../world/track';
import type { Moment } from './frame';

/** Un momento del juego; su circuito dice qué pisan las ruedas y contra qué choca el coche; su coche, cuál de los dos Model 3 es, y su reloj de carrera, cuándo se anima el público. */
type Heard = Moment & { track?: Track; body?: { p: { coche?: string } }; salidaReloj?: { verde: number | null; meta: boolean } };

export class Sound {
  private audio: GameAudio | null = null; private started = false; private ears = new Ears(); private signals = new Signals(); private stopped = false; private hidden = false; private phase: Phase | '' = ''; private volumes = [.8, 1, 1]; private hora: Hora = { mundo: 0, verde: null, meta: false }; private reloj = 0;

  async load(loader: Loader) { const a = new GameAudio(), crash = loader.bytes('audio/crash.pack'); crash.catch(() => { }); this.gente(loader, a); await a.load(loader.base, crash); this.audio = a; this.volume(); }
  /** Quién hay en la calle: las mismas listas con las que se pinta. Si no están, la calle se queda callada. */
  private gente(loader: Loader, a: GameAudio) { loader.pack('ciudad/ciudad.pack').then(async p => { const de = (k: string) => p.has(k) ? p.get<Float32Array>(k) : null; a.setGente({ publico: await de('publico'), sillas: await de('sillas') }); }).catch(e => console.warn('la calle no suena:', String(e))); }
  /** Los navegadores solo dejan sonar tras una tecla o un clic. */
  unlock() { if (!this.audio || this.started) return; this.started = true; this.audio.start().catch(e => { this.started = false; console.warn('sonido:', String(e)); }); }
  settings(s: Settings) { this.volumes = [s.volume, s.engineVolume, s.effectsVolume]; this.volume(); }
  private volume() { const [a, b, c] = this.volumes; this.audio?.setVolumes(a * (this.phase && BEHIND[this.phase] || 1), b, c); }
  /** la página no se ve */
  hide(hidden: boolean) { this.hidden = hidden; this.audio?.setPaused(this.stopped || hidden); }

  /** Una vez por imagen, después del juego. held = la repetición está parada; tiempo = el reloj de la imagen, que en el menú es el de la calle. */
  update(g: Heard, hud: HudState, dt: number, held: boolean, wiperPhase?: number, tiempo?: number) {
    this.reloj += dt; const A = this.audio, ph = hud.phase, beeps = this.signals.next(g.salida, hud); if (!A) return; if (ph !== this.phase) { this.phase = ph; this.volume(); } const stop = ph === 'pause' || held; if (stop !== this.stopped) { this.stopped = stop; A.setPaused(stop || this.hidden); } if (stop) return;
    const v = g.view, mode = heardFrom(v); if (v.cut) this.ears.look(mode, v.matrix, g.car, 0); A.setTrack(g.track ?? null); A.setCoche(g.body?.p.coche); A.update(g.car, g.events, g.weather, this.ears.look(mode, v.matrix, g.car, dt, wiperPhase), dt, g.damage, horaDe(g, tiempo ?? this.reloj, this.hora)); for (const b of beeps) A.beep(b); const q = g.track?.libre?.destinos?.toque(); if (q) A.beep(q);
  }
  dispose() { this.audio?.dispose(); this.audio = null; }
}
