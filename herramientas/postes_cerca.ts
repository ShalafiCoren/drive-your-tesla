import { readFileSync } from 'node:fs';
import { parsePack } from '../src/core/pack.ts';
import { Track } from '../src/world/track.ts';
const p: any = parsePack(new Uint8Array(readFileSync('public/assets/ciudad/circuito.pack')) as any, 'c');
const T: any = await (Track as any).from(p); const [d0, s0, s1, an] = [2, 3, 4, 5].map((k, i) => Number(process.argv[k] ?? [5.6, 1230, 1352, 1.6][i]));
const L: any[] = []; for (const o of T.solids) { const q = T.project(o.x, o.y); if (q.s >= s0 && q.s <= s1 && Math.abs(q.d - d0) < an) L.push([o.type, 's', q.s.toFixed(1), 'd', q.d.toFixed(2), 'r', o.r.toFixed(2), 'top', o.top.toFixed(2)]); }
console.log(L.sort((a, b) => a[2] - b[2]).map(x => x.join(' ')).join('\n')); console.log('muros'); for (const w of T.walls) { const a = T.project(w.x0, w.y0), q = { s: a.s, d: a.d }, b = T.project(w.x1, w.y1); if (q.s >= s0 && q.s <= s1 && Math.min(Math.abs(q.d - d0), Math.abs(b.d - d0)) < an) console.log(w.kind, q.s.toFixed(1), q.d.toFixed(2), '->', b.s.toFixed(1), b.d.toFixed(2), 'alto', w.top.toFixed(2)); }
