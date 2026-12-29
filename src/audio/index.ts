/** El sonido del juego. Todo se calcula en vivo en el hilo de sonido (synth.ts); esta clase lo arranca y le cuenta, una vez por imagen, qué hace el coche.
 *
 *   const audio = new GameAudio(); await audio.load('assets/');            antes del primer clic: el hilo de sonido se prepara solo; las grabaciones de choques llegan después
 *   un botón: audio.start();                                               los navegadores solo dejan sonar tras un clic o una tecla
 *   audio.setTrack(track);                                                 qué pisan las ruedas, contra qué se choca, dónde hay fachadas y mar
 *   audio.setGente({ publico, sillas });                                   quién hay en la calle (las listas de ciudad.pack)
 *   audio.setCoche('anterior');                                            cuál de los dos Model 3 es: el anterior suena más por dentro
 *   cada imagen: audio.update(coche, sucesos, tiempo, vista, dt, daños);   sin llamadas durante un tercio de segundo = silencio
 *
 * Una repetición no pide nada más: el reloj del coche (car.t) dice si está parada, si se rebobina (las dos, calladas) y si va a cámara lenta (todo más lento y más grave a la vez).
 * Viene del GameAudio de RallyBench (Matthew Abides, MIT). */
import type { CarEvent, CarState, Weather } from '../types.ts';
import type { DamageNow } from '../damage/types.ts';
import { type Clips, unpackClips } from './clips.ts';
import type { Barrio, Hora } from './calle.ts';
import { BEEPS, Controls, type AudioView } from './controls.ts';
import { SR } from './dsp.ts';
import type { SoundData } from './kit.ts';
import type { BeepKind } from './signals.ts';
import type { ToWorklet } from './worklet.ts';
import workletUrl from './worklet.ts?worker&url';

export { type Barrio, type Hora, horaDe } from './calle.ts';
export { Ears, type AudioView } from './controls.ts';
export { BEHIND, heardFrom, Signals, type BeepKind } from './signals.ts';

/** Lee crash.pack. El navegador descodifica Opus también sin clic. */
export const loadClips = (bytes: Uint8Array): Promise<Clips> => unpackClips(bytes, async ogg => (await new OfflineAudioContext(1, 1, SR).decodeAudioData(ogg.slice().buffer as ArrayBuffer)).getChannelData(0));
/** Mete el sintetizador en un contexto de audio (también en un OfflineAudioContext). Se cumple cuando está listo. */
export async function addSynth(ctx: BaseAudioContext, data: SoundData = {}): Promise<{ node: AudioWorkletNode; ready: Promise<void> }> {
  await ctx.audioWorklet.addModule(workletUrl); const node = new AudioWorkletNode(ctx, 'coche-synth', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] }), ready = new Promise<void>((ok, bad) => { node.port.onmessage = e => { if (e.data.ready) ok(); else if (e.data.error) bad(new Error(e.data.error)); }; }); node.port.postMessage({ data } satisfies ToWorklet); return { node, ready };
}

export class GameAudio {
  /** null hasta load(); el estado del audio del navegador */ context: AudioContext | null = null;
  /** el sintetizador dentro de él (para enchufar un medidor) */ get output(): AudioNode | null { return this.node; }
  private ready = false; private clips: Promise<Clips | null> | null = null; private node: AudioWorkletNode | null = null; private making: Promise<void> | null = null; private controls = new Controls(); private time = 0; private paused = false; private sleep = 0; private wanted = false; private held = false;

  /** base = carpeta de los datos ("assets/"). `crash` = contenido de audio/crash.pack cuando lo carga otro. */
  async load(base: string, crash?: Promise<Uint8Array>): Promise<void> {
    this.clips = (crash ?? fetch(base + 'audio/crash.pack').then(async r => new Uint8Array(await r.arrayBuffer()))).then(loadClips).catch(e => { console.warn('los choques no suenan:', String(e)); return null; }); this.ready = true;
    // el contexto puede existir antes del primer clic, solo tiene que esperar; mientras, el sintetizador se construye en su hilo
    try { await this.make(); } catch { this.context = null; this.making = null; /* start() lo intenta otra vez */ }
  }
  private make() {
    return this.making ??= (async () => { const c = this.context = new AudioContext({ sampleRate: SR, latencyHint: 'interactive' }), { node, ready } = await addSynth(c); this.node = node; ready.catch(e => console.warn('sonido:', e.message)); node.connect(c.destination); if (this.paused) this.send({ pause: true }); this.clips?.then(clips => { if (clips) { this.send({ clips }); this.clips = null; } }); })();
  }
  private send(m: ToWorklet) { this.node?.port.postMessage(m); }

  /** Se llama desde un clic o una tecla. */
  async start(): Promise<void> { if (!this.ready) return; this.wanted = true; const resume = this.context?.resume(); await this.make(); await (resume ?? this.context!.resume()); if (this.paused) this.setPaused(true); }

  /** El circuito por el que va el coche. */
  setTrack(track: Parameters<Controls['use']>[0]) { this.controls.use(track); }
  /** El público y las terrazas. Pueden llegar cuando el juego ya corre. */
  setGente(b: Barrio | null) { this.controls.gente(b); }
  /** El Model 3 nuevo o el anterior. */
  setCoche(coche: string | undefined) { this.controls.anterior = coche === 'anterior'; }
  /** Una vez por imagen. dt = segundos desde la anterior, en el reloj del juego; hora = qué hora es en la calle y en la carrera (horaDe). */
  update(car: CarState, events: readonly CarEvent[], weather: Weather, view: AudioView, dt: number, damage: DamageNow | null = null, hora?: Hora) {
    const C = this.controls; if (hora) C.hora = hora; if (!this.wanted || this.paused || dt <= 0 || this.context?.state !== 'running') { C.reset(); C.events.length = 0; return; }
    C.update(car, events, weather, view, dt, damage); this.time += Math.min(dt, .25) * C.rate;
    // una repetición parada o que se rebobina no suena: nada de una nota clavada para siempre
    if (C.still !== this.held) { this.held = C.still; this.send({ pause: this.held }); } if (this.held) { C.events.length = 0; return; }
    this.send({ row: C.row.slice(), events: C.events.length ? Float32Array.from(C.events) : null, time: this.time }); C.events.length = 0;
  }

  /** 0 … 1 cada uno: todo, motor (con el aviso a peatones) y lo demás. .8 es lo normal; 0 = silencio. */
  setVolumes(master: number, engine: number, effects: number) { this.controls.volumes = [master, engine, effects]; }
  /** Se apaga en 30 ms y el hilo de sonido se duerme. */
  setPaused(paused: boolean) {
    this.paused = paused; clearTimeout(this.sleep); this.send({ pause: paused || this.held }); const c = this.context; if (!c || !this.wanted) return; if (paused) this.sleep = setTimeout(() => { if (this.paused) c.suspend().catch(() => {}); }, 250) as unknown as number; else c.resume().catch(() => {});
  }
  /** Las señales del cronómetro. */
  beep(kind: BeepKind) { if (this.wanted) this.send({ beep: BEEPS[kind] }); }
  dispose() { clearTimeout(this.sleep); this.wanted = false; this.send({ end: true }); this.node?.disconnect(); this.context?.close().catch(() => {}); this.node = null; this.context = null; this.making = null; }
}
