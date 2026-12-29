/** Choques: lo que se oye cuando el coche da contra algo, y lo que queda roto después.
 *
 *  Los sonidos son grabaciones (clips.ts), varias versiones de cada una: nunca dos veces seguidas la misma, y cada vez un poco más aguda o más grave. Cuándo entran:
 *    un golpe          la cosa golpeada y la chapa que cede, en tres fuerzas; si el golpe sigue, sube o pasa a la fuerza siguiente; después la chapa se asienta
 *    cristal y piezas  se rompen en el momento; lo que se suelta cae al suelo tras el tiempo de su caída y rebota, más atrás cuanto más deprisa sigue el coche
 *    lo que dura       bucles: la carrocería que roza algo, un capó suelto, un paragolpes que arrastra, viento por los huecos
 *
 *  Salen dos versiones: `inside` para el habitáculo y `body` para quien escucha en la calle. Mientras no hay nada, no hace nada.
 *  Viene del Crash de RallyBench (Matthew Abides, MIT), con las cosas de una ciudad en vez de las de un bosque. */
import { Biquad, clamp, clip01, db, design, FRAME, Rand, SR, sst, tanh } from './dsp.ts';
import { type Clips, Player, type Round } from './clips.ts';
import { C, EV, MADE, ROOF } from './controls.ts';
import { FIRST_LAMP, FIRST_PANE, ID } from '../damage/types.ts';

const DT = FRAME / SR, F = () => new Float32Array(FRAME);
/** Dónde suena: lado izquierdo y derecho de la carrocería, la chapa que se dobla ahí, el suelo, los cristales, dentro, los oídos de quien conduce. */
const LEFT = 0, RIGHT = 1, METAL = 2, ROAD = 4, PANE = 5, CABIN = 6, EARL = 7, EARR = 8, BUSES = 9;

// ---------------------------------------------------------------- volumen de cada cosa
/** Un golpe que quita v m/s, en dB contra uno de 25; las fuerzas flojo, medio y fuerte se grabaron esos dB por debajo de la más fuerte y empiezan a esas velocidades. */
const loud = (v: number) => clamp(15.5 * Math.log(v / 25) / Math.log(25), -21, 2), BASE = [-9, -4, 0], FROM = [0, 3.2, 8];
/** la chapa contra lo golpeado */ const FOLD = .62; /** todo junto: fuera, dentro, el empujón en el asiento */ const OUT = 2, IN = 2.7, PUSH = 1.8;

const three = (name: string) => [name + '_soft', name + '_mid', name + '_hard'], one = (name: string) => [name, name, name], CRUMPLE = three('crumple'), CRUSH = three('roof_crush');
/** Lo que dura, en el orden de `last`. */
const LOOPS = ['scrape_wood', 'scrape_stone', 'scrape_ground', 'bonnet_flap', 'drag', 'steam', 'wind_side', 'wind_side', 'wind_front', 'wind_front'].map(n => 'loop_' + n);
/** Lo que contesta cada cosa: sus grabaciones, el tono (1 = como se grabó, menos = más grande y más hueco), su volumen y cuánta chapa se oye encima. */
interface Thing { clips: string[]; step: number; gain: number; fold: number; /** grabado en una sola fuerza: todo el volumen lo pone la velocidad perdida */ flat?: boolean; /** otra grabación que la acompaña desde estos m/s */ also?: [string, number, number, number] }
const HIT: Record<number, Thing> = {
  [MADE.road]: { clips: three('hit_asphalt'), step: 1, gain: 1, fold: 1 }, [MADE.wall]: { clips: three('hit_stone'), step: .92, gain: 1, fold: 1 }, [MADE.house]: { clips: three('hit_stone'), step: 1, gain: 1, fold: 1.05 },
  /** barrera de plástico llena de agua a medias: hueca, grande y sin chapa */ [MADE.barrier]: { clips: one('bounce_bumper'), step: .66, gain: 2.3, fold: .42, flat: true, also: ['tear_bumper', .7, .8, 2] },
  [MADE.car]: { clips: three('crumple'), step: 1.12, gain: 1, fold: 1.1, also: ['part_loose', .7, 1, 1.5] }, [MADE.lamp]: { clips: one('hit_sign'), step: .72, gain: 1.9, fold: 1.1, flat: true, also: ['hit_stone_mid', .7, .9, 4] },
  [MADE.tree]: { clips: three('hit_tree'), step: 1, gain: 1, fold: .9, also: ['hit_bush', .5, 1, 2] }, [MADE.thing]: { clips: ['hit_post', 'hit_asphalt_mid', 'hit_asphalt_hard'], step: .9, gain: 1.1, fold: .9, also: ['hit_sign', .4, .9, 2] },
  [MADE.thin]: { clips: one('hit_post'), step: 1.05, gain: 1, fold: 0 }, [MADE.soft]: { clips: one('hit_bush'), step: 1, gain: 1, fold: 0 },
};
/** Con qué bucle roza cada cosa: 0 madera, 1 piedra, 2 suelo; tono, volumen y lo apagado que va (1 = como se grabó). */
const RUB: Record<number, [number, number, number, number]> = { [MADE.road]: [2, 1, 1, 1], [MADE.wall]: [1, 1, 1, 1], [MADE.house]: [1, 1.06, 1, 1], [MADE.barrier]: [2, .80, .8, .35], [MADE.car]: [1, 1.22, .8, 1], [MADE.lamp]: [1, 1.15, .7, 1], [MADE.tree]: [0, 1, .9, 1], [MADE.thing]: [1, 1.1, .8, 1], [MADE.thin]: [1, 1.2, .5, 1], [MADE.soft]: [0, 1, .3, .5] };
/** Piezas que se sueltan: cómo se arrancan, cómo caen, volumen, desde qué altura (m) y cuántas veces rebotan. */
const small = (g: number, h: number): Part => ['tear_small', 'bounce_small', g, h, 2]; type Part = [string, string, number, number, number]; const bumper = (h: number): Part => ['tear_bumper', 'bounce_bumper', 1, h, 1];
const PART: Record<number, Part> = { [ID.bumperF]: bumper(.35), [ID.bumperR]: bumper(.4), [ID.bonnet]: ['tear_bonnet', 'bounce_bonnet', 1, 1.1, 1], [ID.pod]: small(.8, .6), [ID.mirrorL]: small(.55, 1), [ID.mirrorR]: small(.55, 1), [ID.spoiler]: small(.8, 1.4), [ID.scoop]: small(.6, 1.5), [ID.skirtL]: small(.75, .2), [ID.skirtR]: small(.75, .2), [ID.flapFL]: small(.35, .2), [ID.flapFR]: small(.35, .2), [ID.flapRL]: small(.35, .2), [ID.flapRR]: small(.35, .2) };

/** Todas las grabaciones que se usan aquí (pruebas). */
export const SOUNDS = [...new Set([...Object.values(HIT).flatMap(t => [...t.clips, ...(t.also ? [t.also[0]] : [])]), ...CRUMPLE, ...CRUSH, ...Object.values(PART).flatMap(p => [p[0], p[1]]), 'part_loose', 'settle', 'glass_lamp', 'glass_fall_road', 'glass_fall_cabin', 'window_crack', 'window_burst', 'windscreen_crack', 'windscreen_craze', 'windscreen_out', ...LOOPS])];

/** Un sonido que aún no ha llegado: v = velocidad de la pieza al soltarse, far = lo atrás que queda ya, again = cuántas veces más, cada `gap` segundos. */
interface Later { on: boolean; wait: number; name: string; g: number; step: number; bus: number; v: number; far: number; again: number; gap: number }

export class Crash {
  /** lo que oye alguien en la calle, a un metro */ readonly body = F();
  /** lo que entra al habitáculo, por su sitio; `left`, `right`: directo a los oídos; `deep`: lo que se siente en el asiento */ readonly inside = { floor: F(), fl: F(), fr: F(), glass: F(), belt: F(), left: F(), right: F(), deep: F() };
  /** Lo demás se aparta en el factor `duck`, al principio y al final del tramo. */ duck0 = 1; duck1 = 1;
  private r = new Rand(303); private bus = Array.from({ length: BUSES }, F); private play = new Player(this.bus, this.r); private later: Later[] = Array.from({ length: 24 }, () => ({ on: false, wait: 0, name: '', g: 0, step: 1, bus: 0, v: 0, far: 0, again: 0, gap: 0 }));
  /** velocidad perdida en este contacto / 16 m/s; desde cuándo no hay golpe; lado del último; cuánto se aparta lo demás y cuánto tiempo */ private load = 0; private quiet = 9; private side = 0; private back = 0; private hold = 0; private speed = 0;
  /** el golpe de esta imagen: velocidad perdida y, al menos, perdida / 16 m/s, y su parte más fuerte */ private now = { lost: 0, least: 0, top: 0, side: 0, what: 0, roof: false }; /** el golpe que se oye: contra qué, su fuerza 0 … 2, sus sonidos */ private what = -1; private tier = 0; private hit = 0; private fold = 0; private more = 0; private broke = 0; private settle = 0; private lamps = 0; private panes = 0; private brush = 0; /** segundos que quedan sin inventar piezas: el modelo de daños las cuenta él */ private told = 0;
  private rub = 0; private rubSide = 0; private rubOn: number = MADE.wall; private gust = 0; private loops = LOOPS.map((name): Round => ({ name, p: 0, g: 0, y: 0 }));
  private dull = [new Biquad(design.lp2(2300)), new Biquad(design.lp2(2300))]; private away = new Biquad(design.lp2(1100)); private low = new Biquad(design.lp2(105)); private thin = [new Biquad(design.hp2(150)), new Biquad(design.hp2(150))]; private t = F();

  /** Las grabaciones; hasta que llegan, un choque no suena. */
  give(c: Clips) { this.play.give(c); for (let k = 0; k < 90; k++) { if (k % 30 === 0) { this.event(EV.crunch, .8, 0, MADE.wall); this.event(EV.torn, .8, 0, ID.bumperF); } this.frame(new Float64Array(C.size)); } this.clear(); }
  /** sonidos que tuvieron que acabar para dejar sitio, y los que suenan ahora (pruebas) */ get cut() { return this.play.dropped; } get voices() { return this.play.active; }
  clear() { this.play.clear(); for (const q of this.later) q.on = false; for (const q of this.loops) q.g = q.y = 0; this.load = this.back = this.hold = this.rub = this.settle = this.lamps = this.panes = this.brush = this.told = this.now.lost = this.now.least = this.now.top = 0; this.duck0 = this.duck1 = 1; this.quiet = 9; this.what = -1; for (const b of [...this.dull, ...this.thin, this.away, this.low]) b.reset(); }

  // ---------------------------------------------------------------- lo que ha pasado
  /** what = número de la pieza en cristales y piezas; en lo demás, MADE: contra qué (+ ROOF: con el techo o un pilar). */
  event(type: number, s: number, side: number, what: number) {
    const N = this.now, roof = type === EV.crunch && what >= ROOF; if (roof) what -= ROOF; if (type === EV.crunch || type === EV.shatter || type === EV.torn) this.told = 3;
    if (type === EV.crunch || (type === EV.hit && what !== MADE.thin && what !== MADE.soft)) {
      // una imagen puede contar varios sitios que ceden, y el mismo golpe otra vez como `hit` (fuerza 1 = 9 m/s): todo es un solo golpe
      if (type === EV.crunch) N.lost += s; else N.least = Math.max(N.least, s * 9 / 16); if (s > N.top || type === EV.crunch && !N.lost) { N.top = Math.max(s, N.top); N.side = side; N.what = what; } if (type === EV.crunch) N.roof = roof;
    } else if ((type === EV.hit || type === EV.scrape) && what === MADE.soft) { if (this.brush <= 0) { this.at('hit_bush', .35 + .5 * s, 0, side); this.brush = this.r.range(.14, .3); } }
    else if (type === EV.hit) { this.side = side; const q = HIT[what]; this.at(q.clips[0], q.gain * (.45 + .75 * Math.min(s, 1)), 0, side, q.step); } else if (type === EV.scrape) { this.rub = Math.max(this.rub, .25 + .75 * s); this.rubSide = side; this.rubOn = what; } else if (type === EV.shatter) this.shatter(what, s, side); else if (type === EV.torn) this.torn(what, s, side);
  }
  /** Un sonido en la carrocería, más del lado donde ha sido. */
  private at(name: string, g: number, late: number, side = this.side, step = 1, bus = LEFT) { return this.play.play(name, g, late, step * this.r.lognormal(0, .045), bus, Math.sqrt(.5 - .4 * side), bus + 1, Math.sqrt(.5 + .4 * side)); }

  /** La chapa cede. s = velocidad perdida / 16 m/s; un contacto largo lo cuenta muchas veces. */
  private press(s: number, side: number, what: number, roof: boolean) {
    const r = this.r, all = this.load = Math.min(this.load + s, 2.4); if (s < .01) return; const v = 16 * all, k = v < FROM[1] ? 0 : v < FROM[2] ? 1 : 2, T = HIT[what] ?? HIT[MADE.wall], g = db(loud(v) - BASE[k]), hit = (T.flat ? db(loud(v)) : g) * T.gain, m = FOLD * T.fold * sst(.4, 5, v), fresh = this.quiet > .12 || what !== this.what, P = this.play; this.quiet = 0; this.side = side;
    if (fresh || k > this.tier) {
      // cuanto más fuerte, más grave; la chapa empieza un momento después que la cosa
      const deep = 1.05 - .10 * Math.min(all, 1.5); if (fresh) this.more = this.broke = 0; else { P.turn(this.hit, 0, .03); P.turn(this.fold, 0, .05); } this.what = what; this.tier = k; this.hit = this.at(T.clips[k], hit, 0, side, deep * T.step); this.fold = this.at((roof ? CRUSH : CRUMPLE)[k], g * m, r.range(.001, .010) * SR, side, deep, METAL); P.turn(this.fold, .35 * g * m, 1.1);
      const A = T.also; if (fresh && A && v > A[3]) this.at(A[0], A[1] * db(loud(v)) * 1.6, r.range(.012, .05) * SR, .5 * side, A[2] * deep);
    } else { P.turn(this.hit, hit, .012); P.turn(this.fold, .8 * g * m, .02); }
    // lo que hay detrás del paragolpes va después: más largo y más pesado cuanta más velocidad había
    if (v > 10 && !this.more && what !== MADE.barrier) this.more = this.at(CRUMPLE[2], .6 * db(loud(v)) * sst(8, 20, v), r.range(.07, .13) * SR, .4 * side, .78, METAL);
    // si nadie cuenta qué se ha roto: un faro, plástico que se parte, algo que queda suelto
    if (this.told <= 0 && !this.broke && what !== MADE.barrier && v > 6.5) { this.broke = 1; const e = sst(5, 14, v); this.at('glass_lamp', .55 * e + .15, r.range(.008, .03) * SR, side); this.at('tear_small', .4 + .4 * e, r.range(.02, .06) * SR, .5 * side); if (v > 9) { this.at('tear_bumper', .55 * e, r.range(.03, .09) * SR, .4 * side); this.soon('glass_fall_road', .35 * e, r.range(.26, .38)); this.soon('bounce_small', .4 * e, r.range(.35, .55), ROAD, 1, .42); } }
    if (all > .2) this.settle = r.range(.7, 1.1); this.hold = Math.max(this.hold, .08 + .34 * Math.min(all, 1)); this.back = Math.max(this.back, .80 * sst(.08, .8, all));
  }
  /** En un toque suave los trozos no vuelan lejos: cristal y piezas suenan menos que en un choque. */
  private get hard() { return .35 + .65 * clip01((this.load + this.now.lost) / .7); }
  private pane(name: string, g: number, late: number, side: number) { this.play.play(name, g / (1 + .9 * this.panes++), late, this.r.lognormal(0, .04), PANE, 1, side < 0 ? LEFT : RIGHT, .35); }
  private soon(name: string, g: number, wait: number, bus = ROAD, again = 0, gap = 0) { let q = this.later[0]; for (const o of this.later) { if (!o.on) { q = o; break; } if (o.g < q.g) q = o; } q.on = true; q.name = name; q.g = g; q.wait = wait; q.bus = bus; q.step = this.r.lognormal(0, .06); q.v = this.speed; q.far = 0; q.again = again; q.gap = gap; }
  private shatter(part: number, s: number, side: number) {
    const r = this.r, late = r.range(.004, .03) * SR;
    if (part === ID.windscreen) { if (s >= .8) { this.pane('windscreen_out', .62, late, side); this.soon('glass_fall_cabin', .8, r.range(.16, .28), CABIN); this.soon('glass_fall_road', .5, r.range(.30, .42)); } else this.pane(s > .5 ? 'windscreen_craze' : 'windscreen_crack', .75, late, side); }
    else if (part >= FIRST_PANE) { if (s > .5) { this.pane('window_burst', .7, late, side); if (this.panes < 2) { this.soon('glass_fall_road', .8, r.range(.32, .45)); this.soon('glass_fall_cabin', .6, r.range(.22, .34), CABIN); } } else this.pane('window_crack', .7, late, side); }
    // un morro lleno de faros, todas las ventanas a la vez: cada uno más suma menos
    else if (part >= FIRST_LAMP) { const g = this.hard / (1 + .9 * this.lamps); if (this.lamps < 3.5) this.at('glass_lamp', .9 * g, late + .02 * this.lamps * SR, side); if (this.lamps < 1.5) this.soon('glass_fall_road', .5 * g, r.range(.26, .36)); this.lamps++; }
  }
  private torn(part: number, s: number, side: number) {
    const P = PART[part]; if (!P) return; const r = this.r, [tear, land, size, height, again] = P, late = r.range(.004, .04) * SR, g = size * this.hard; if (s < .4) { this.at('part_loose', .85 * g, late, side); return; } this.at(tear, g, late, side); this.soon(land, .95 * g, Math.sqrt(2 * height / 9.81) * r.range(.8, 1.4) + .06, ROAD, again, land === 'bounce_small' ? .42 : .85);
  }

  // ---------------------------------------------------------------- un tramo
  /** x = la fila de mandos al final del tramo. Dice si hay algo que oír. */
  frame(x: Float64Array): boolean {
    const v = this.speed = Math.max(x[C.speed], 0), r = this.r, N = this.now, P = this.play; if (N.top > 0) { this.press(Math.max(N.lost, N.least - this.load), N.side, N.what, N.roof); N.lost = N.least = N.top = 0; N.roof = false; }
    this.quiet += DT; this.told -= DT; this.load *= Math.exp(-DT / .25); if (this.load < 1e-3) this.load = 0; this.lamps *= Math.exp(-DT / .25); this.panes *= Math.exp(-DT / .4); this.brush -= DT; let busy = P.active > 0 || this.load > 0;
    if (this.settle > 0 && (this.settle -= DT) <= 0) { this.at('settle', r.range(.5, .9) * .8, 0, .5 * this.side); busy = true; } else if (this.settle > 0) busy = true;
    for (const q of this.later) if (q.on) {
      busy = true; q.wait -= DT; q.far += Math.max(0, v - q.v) * DT; q.v *= Math.exp(-DT / .6); if (q.wait > 0) continue; const road = q.bus === ROAD ? 1 : 0; P.play(q.name, q.g / (1 + road * q.far / 5), r.next() * FRAME, q.step * r.lognormal(0, .03), q.bus, 1, CABIN, road ? 0 : .3);
      if (q.again > 0) { q.again--; q.wait = q.gap * r.range(.8, 1.25); q.gap *= .8; q.g *= r.range(.35, .55); } else q.on = false;
    }
    for (const b of this.bus) b.fill(0); P.run(); if (this.last(x, v)) busy = true;
    if (this.hold > 0) this.hold -= DT; else { this.back *= Math.exp(-DT / (.15 + .35 * this.back)); if (this.back < 1e-3) this.back = 0; } this.duck0 = this.duck1; this.duck1 += (1 - this.back - this.duck1) * (1 - this.back < this.duck1 ? .85 : 1); if (this.back === 0) this.duck1 = 1;
    if (!busy && this.back === 0) return false; this.mix(); return true;
  }

  /** Lo que dura: el roce, y lo que cuelga o está abierto. Eso se oye minutos, así que queda detrás del motor y va y viene con las rachas. */
  private last(x: Float64Array, v: number): boolean {
    const [wood, stone, ground, flap, drag, steam, windL, windR, frontL, frontR] = this.loops, P = this.play; let any = false;
    { const e = this.rub * Math.min(1, .20 + v / 13), [k, pitch, much, open] = RUB[this.rubOn] ?? RUB[MADE.wall], l = Math.sqrt(.5 - .4 * this.rubSide), q = Math.sqrt(.5 + .4 * this.rubSide), step = pitch * (.80 + .32 * Math.min(v / 18, 1.3)), g = .72 * much * Math.pow(e, .7); any = P.round(wood, k === 0 ? g : 0, step, LEFT, l, RIGHT, q, open) || any; any = P.round(stone, k === 1 ? g : 0, step, LEFT, l, RIGHT, q, open) || any; any = P.round(ground, k === 2 ? g : 0, step, LEFT, l, RIGHT, q, open) || any; this.rub *= Math.exp(-DT / .10); if (this.rub < .01) this.rub = 0; }
    const open = clip01(x[C.cracks] - 1), all = x[C.steam] + x[C.holeL] + x[C.holeR] + open + x[C.flap] + x[C.drag]; if (all > 0) this.gust += (this.r.normal() - this.gust * .09) * .12; const gust = clamp(1 + .45 * this.gust, .3, 1.8), wind = (v / 28) ** 2;
    // el capó: el viento lo levanta y vuelve a caer en su enganche
    let shake = 0; for (let i = 0; i < 4; i++) shake += x[C.shake + i]; const lift = x[C.flap] * (.8 * Math.min(wind, 1.4) ** 1.25 * gust + .12 * Math.min(shake, 2) * clip01(v / 6)); any = P.round(flap, .34 * lift, .85 + .25 * Math.min(wind, 1.3), LEFT, .7, RIGHT, .7) || any;
    // paragolpes o faldón por el suelo
    const rub = x[C.drag] * clip01((v - 1) / 4) * Math.min(1.2, (v / 20) ** .7) * (1 - x[C.air]) * (.6 + .4 * gust), side = x[C.dragSide]; any = P.round(drag, .32 * rub, .8 + .3 * Math.min(v / 20, 1.4), ROAD, 1, side < 0 ? LEFT : RIGHT, .2 * Math.abs(side)) || any;
    // viento por los huecos: cada oído en su sitio del bucle
    any = P.round(steam, .36 * x[C.steam], 1, LEFT, .5, RIGHT, .5) || any; const w = (v / 28) ** 1.8 * clamp(1 + .2 * this.gust, .5, 1.5), wide = (a: number) => w * a / (.5 + .65 * a), a = Math.max(0, x[C.holeL] - .8 * open), b = Math.max(0, x[C.holeR] - .8 * open);
    any = P.round(windL, .32 * wide(a + .3 * b), 1, EARL) || any; any = P.round(windR, .32 * wide(b + .3 * a), 1.03, EARR) || any; any = P.round(frontL, .30 * w * open, 1, EARL) || any; any = P.round(frontR, .30 * w * open, .97, EARR) || any; return any;
  }

  /** De los sitios a los dos que escuchan. */
  private mix() {
    const [L, R, ML, MR, road, pane, cab, earL, earR] = this.bus, I = this.inside, out = this.body, t = this.t; this.thin[0].run(ML, ML, FRAME); this.thin[1].run(MR, MR, FRAME);     // los graves los pone lo golpeado, no la chapa
    for (let i = 0; i < FRAME; i++) { L[i] += ML[i]; R[i] += MR[i]; out[i] = 1.2 * tanh(OUT * (L[i] + R[i] + road[i] + .8 * pane[i] + .3 * cab[i]) / 1.2); t[i] = L[i] + R[i]; }
    // lo más grave llega solo como empujón en el asiento; lo demás, por la chapa que está a un metro: más apagado, pero cerca
    this.low.run(t, I.deep, FRAME); this.dull[0].run(L, I.fl, FRAME); this.dull[1].run(R, I.fr, FRAME); this.away.run(road, I.floor, FRAME);
    for (let i = 0; i < FRAME; i++) { const l = .55 * I.fl[i] + .45 * L[i], r = .55 * I.fr[i] + .45 * R[i], m = .75 * pane[i] + .8 * cab[i] + .25 * road[i]; I.left[i] = 1.1 * tanh(IN / 1.1 * (.85 * l + .5 * r + m)) + earL[i]; I.right[i] = 1.1 * tanh(IN / 1.1 * (.5 * l + .85 * r + m)) + earR[i]; I.fl[i] *= .8; I.fr[i] *= .8; I.glass[i] = .3 * pane[i]; I.belt[i] = .3 * cab[i]; I.deep[i] *= PUSH; }
  }
}
