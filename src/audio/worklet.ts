/** El hilo de sonido: lleva el sintetizador, recibe un mensaje por imagen y entrega 128 muestras cada vez. */
import type { Clips } from './clips.ts';
import { Synth } from './synth.ts';
import type { SoundData } from './kit.ts';

// los tipos de AudioWorkletGlobalScope no vienen en la biblioteca del DOM
declare class AudioWorkletProcessor { readonly port: MessagePort }
declare function registerProcessor(name: string, processor: unknown): void;
declare const currentTime: number;

/** Lo que manda la página. */
export type ToWorklet =
  | { data: SoundData } | { /** las grabaciones de choques: llegan después */ clips: Clips }
  /** estado del coche de una imagen */ | { row: Float32Array; events: Float32Array | null; time: number }
  /** los estados de un viaje entero, con el reloj del hilo de sonido (pruebas) */ | { script: { row: Float32Array; events: Float32Array | null; time: number }[] }
  | { beep: number } | { pause: boolean } | { end: true };

class CocheSynth extends AudioWorkletProcessor {
  private synth: Synth | null = null; private alive = true; private script: { row: Float32Array; events: Float32Array | null; time: number }[] = []; private next = 0; private paused = false; private one = new Float32Array(128);
  constructor() { super(); this.port.onmessage = e => this.hear(e.data as ToWorklet); }

  private hear(m: ToWorklet) {
    if ('row' in m) this.synth?.post(m.row, m.events ?? [], m.time);
    else if ('data' in m) { try { const s = new Synth(m.data); s.pause(this.paused); this.synth = s; this.port.postMessage({ ready: true }); } catch (e) { this.port.postMessage({ error: String(e) }); } }
    else if ('clips' in m) this.synth?.crash.give(m.clips);
    else if ('beep' in m) this.synth?.beep(m.beep);
    else if ('pause' in m) { this.paused = m.pause; this.synth?.pause(m.pause); }
    else if ('script' in m) { this.script = m.script; this.next = 0; }
    else if ('end' in m) this.alive = false;
  }

  process(_: Float32Array[][], outputs: Float32Array[][]) {
    const s = this.synth, [l, r] = outputs[0]; if (!s || !l) return this.alive; while (this.next < this.script.length && this.script[this.next].time <= currentTime) { const q = this.script[this.next++]; s.post(q.row, q.events ?? [], q.time); }
    s.render(l, r ?? this.one); return this.alive;
  }
}
registerProcessor('coche-synth', CocheSynth);
