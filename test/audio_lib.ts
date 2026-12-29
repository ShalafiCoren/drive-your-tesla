/** Lo que comparten las pruebas de sonido: escribir un WAV, leer las grabaciones de choques sin navegador, y medir volumen y bandas. */
// @ts-nocheck – corre en Node, y el proyecto no lleva los tipos de Node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { unpackClips } from '../src/audio/clips.ts';
import { Biquad, SR } from '../src/audio/dsp.ts';
import { parsePack } from '../src/core/pack.ts';

export function wav(file, l, r, bits = 32) {
  const n = l.length, w = bits / 4, b = Buffer.alloc(44 + w * n); b.write('RIFF', 0); b.writeUInt32LE(36 + w * n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(bits === 16 ? 1 : 3, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(SR, 24); b.writeUInt32LE(w * SR, 28); b.writeUInt16LE(w, 32); b.writeUInt16LE(bits, 34); b.write('data', 36); b.writeUInt32LE(w * n, 40);
  const k = bits === 16 ? 32767 : 1, f = new (bits === 16 ? Int16Array : Float32Array)(b.buffer, b.byteOffset + 44, 2 * n); for (let i = 0; i < n; i++) { f[2 * i] = l[i] * k; f[2 * i + 1] = r[i] * k; } fs.writeFileSync(file, b);
}
const CRASH = path.join(import.meta.dirname, '../public/assets/audio/crash.pack');
/** Node no sabe Opus: lo hace ffmpeg. */
export const CLIPS = await unpackClips(new Uint8Array(fs.readFileSync(CRASH)), ogg => { const q = spawnSync('ffmpeg', ['-v', 'error', '-i', '-', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-'], { input: ogg, maxBuffer: 1 << 28, windowsHide: true }); if (q.status !== 0) throw new Error('hace falta ffmpeg: ' + (q.error ?? q.stderr)); return new Float32Array(q.stdout.buffer.slice(q.stdout.byteOffset, q.stdout.byteOffset + q.stdout.length)); });
export const grabaciones = () => CLIPS;
let calle = null;
/** Quién hay en la calle: las listas que lee src/app/sound.ts. */
export const barrio = () => calle ??= (async () => { const p = parsePack(new Uint8Array(fs.readFileSync(path.join(import.meta.dirname, '../public/assets/ciudad/ciudad.pack')))), de = k => p.has(k) ? p.get(k) : null; return { publico: await de('publico'), sillas: await de('sillas') }; })();

/** Volumen como en ITU-R BS.1770, LUFS: los `window` segundos más fuertes entre dos momentos, o la media con window = 0. */
export function volumen(L, R, from = 0, to = L.length / SR, window = 0) {
  const n = L.length, sum = new Float64Array(n + 1), y = new Float32Array(n), both = [L, R].map(x => { const z = new Float32Array(n); new Biquad([1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, .73248077421585]).run(x, y, n); new Biquad([1, -2, 1, -1.99004745483398, .99007225036621]).run(y, z, n); return z; }), a = Math.round(from * SR), b = Math.min(n, Math.round(to * SR)), w = window ? Math.round(window * SR) : b - a;
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + both[0][i] ** 2 + both[1][i] ** 2; let best = 0; for (let i = a; i + w <= b; i += 240) best = Math.max(best, sum[i + w] - sum[i]); return -.691 + 10 * Math.log10(best / w + 1e-12);
}
