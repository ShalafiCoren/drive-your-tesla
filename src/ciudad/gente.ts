/** La gente: el publico de pie detras de las vallas, quien anda por las aceras, quien mira un escaparate y quien esta sentado en una terraza. Datos: ciudad/gente.pack (pipeline/ciudad/gente.py y gente_calle.py) y las listas `publico` y `sillas` de ciudad.pack.
 *  Cuando el coche se acerca lo miran y el publico se anima. Todo sale del reloj del mundo y de donde esta el coche: la repeticion y el video dan lo mismo cada vez. */
import type { Loader } from '../core/loader';
import { bufferOf, shader } from '../core/gpu';
import { depthState, entry, layoutOf } from '../render/layouts';
import type { Renderer } from '../render/renderer';
import type { FrameInput, WorldPart, WorldView } from '../render/parts';
import { SHARED_GROUND } from '../render/shared';
import codigo from './wgsl/gente.wgsl?raw';
import mueve from './wgsl/gente_mueve.wgsl?raw';

export const GENTE_CODE = codigo;
type RGB = [number, number, number];
/** primer indice, indices macizos, indices de mechones, primer punto */ type Nivel = [number, number, number, number];
interface Modelo { nombre: string; sexo: 'f' | 'm'; alto: number; niveles: Nivel[]; arriba: RGB; abajo: RGB; pelo: RGB }
interface Meta { modelos: Modelo[]; cosas: { paraguas: Nivel[]; movil: Nivel[]; banderin: Nivel[] }; movimientos: string[]; clips: [number, number][]; huesos: string[]; padres: number[]; /** vueltas a una manzana: primer punto, cuantos y metros */ caminos: { de: number; n: number; largo: number }[]; /** del publico, los que caen dentro de una pared */ pared: number[] }
interface Tanda { n: Nivel; de: number; cuantas: number }

const PLANOS = 92, VISTAS = 12, DATOS = 64, FILAS = 148;
/** metros hasta los que vale cada nivel, y a partir de los que ya no se pinta nadie */
const NIVEL = [9, 24, 58], LEJOS = 260, /** lo mismo, para quien no es del publico */ LEJOS_CALLE = 165, /** metros hasta los que se pinta la sombra de los pies */ CONTACTO = 48, NADA = 0, PARAGUAS = 1, MOVIL = 2, BANDERIN = 3, FOTO = 4;
/** segundos que dura como mucho una toma con la camara quieta */ const TOMA = 7;
/** que hace cada uno */ const PUBLICO = 0, PARADO = 1, SENTADO = 2, ANDA = 3;
/** Con falda larga no se sienta nadie: se estira. */
const FALDA = ['Female_Adult_02', 'Female_Adult_06', 'Female_Adult_11', 'Female_Adult_15'];
/** Hacia donde sube el paraguas en ejes de la mano: a medias entre el eje del puno y la vertical de ese movimiento (medido en gente.py). */
const EJE: Record<string, RGB> = { fparaguas_a: [.157, -.057, -.986], fparaguas_b: [.46, .042, -.887], mparaguas_a: [.186, -.098, -.978], mparaguas_b: [.07, -.012, -.997], fbandera: [.157, -.057, .986], mbandera: [.186, -.098, .978] };
/** Colores de ropa de calle una tarde de lluvia, sRGB: casi todo oscuro o neutro. */
const ARRIBA = ['#23252b', '#26324a', '#4e1f27', '#3d463a', '#6f5a42', '#a39c8f', '#5b646e', '#26443d', '#6b3d2d', '#c2bcb0', '#8d7138', '#7a2a31', '#41597a', '#443a4c', '#1b1c20', '#7b4a55', '#33363c', '#2f3a4d', '#54524e', '#857a68', '#39404a', '#2b2b30'], ABAJO = ['#27344c', '#3d5574', '#1c2230', '#4f5763', '#22242a', '#3b3129', '#695a45', '#2e3732', '#5f7896', '#17181b'], PELO = ['#120e0c', '#261911', '#3c2619', '#553620', '#75502b', '#93703f', '#6a645e', '#4a2a1b'], PANUELO = ['#cfc3b0', '#27324d', '#57202f', '#59695a', '#9c7470', '#1c1c21', '#76828f', '#8b7a5a'];
/** color y cuanto deja ver: negro, azul marino, granate, verde, transparente, gris */
const TELAS: [string, number][] = [['#101114', 0], ['#101114', 0], ['#14203f', 0], ['#14203f', 0], ['#5a121f', 0], ['#5a121f', 0], ['#1c3a2c', 0], ['#c9d2d8', .72], ['#c9d2d8', .72], ['#3a3d42', 0], ['#a3161c', 0]];

const lin = (h: string): RGB => [1, 3, 5].map(i => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }) as RGB, LUZ: RGB = [.2126, .7152, .0722], luz = (c: RGB) => c[0] * LUZ[0] + c[1] * LUZ[1] + c[2] * LUZ[2];
/** Matriz que lleva el color medio de una prenda a otro y deja sus sombras y su dibujo. */
function tinte(m: RGB, t: RGB, k: number): number[] { const lm = luz(m), lt = luz(t), g = lt / lm, o: number[] = []; for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) o.push(g * (t[i] / lt * LUZ[j] + k * ((i === j ? 1 : 0) - m[i] / lm * LUZ[j]))); o.push(0); } return o; }
const IGUAL = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
/** azar fijo: el mismo numero para las mismas claves, 0 a 1 */
const azar = (a: number, b: number) => { let x = Math.imul(a + 1, 0x9E3779B1) ^ Math.imul(b + 7, 0x85EBCA6B); x = Math.imul(x ^ (x >>> 15), 0xC2B2AE35); x ^= x >>> 13; x = Math.imul(x, 0x27D4EB2F); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };

export class Gente implements WorldPart {
  readonly name = 'gente'; /** hasta dónde se pinta a la gente, 1 = lo normal. Lo dice el nivel de calidad */ alcance = 1; ready = false; n = 0; meta!: Meta; /** para las pruebas: sitio del coche que ven, o null */ coche: [number, number, number, number] | null = null; /** lo mismo: otra lista de sitios (x, y, z, rumbo, azar, fila, paraguas, talla) */ sitios: Float32Array | null = null; /** triangulos de la ultima vista principal */ triangulos = 0;
  /** lo que le ha tocado a cada uno: modelo, papel y movimientos */ readonly reparto: { modelo: number; cosa: number; quieto: string; animado: string; tipo?: number }[] = [];
  private layout: GPUBindGroupLayout; private module: GPUShaderModule; private group!: GPUBindGroup; private vb!: GPUBuffer; private ib!: GPUBuffer; private bp!: GPUBuffer; private bl!: GPUBuffer; private ba!: GPUBuffer; private marco: GPUBuffer; private marcoD = new Float32Array(8); private calcula!: GPUComputePipeline; private mancha!: GPURenderPipeline; private grupoMueve!: GPUBindGroup;
  private D!: Float32Array; /** sitio de cada uno (x, y, z, rumbo) y por donde va del paso, ocho numeros por persona */ private S!: Float32Array; /** los que no andan son los primeros */ private quietos = 0; private C!: Float32Array; /** por andante: metros de ventaja, metros por ciclo, lado, adelanto cuando va en pareja, y su vaiven: metros, radianes por segundo y principio */ private pasos!: Float64Array;
  private rutas: { de: number; n: number; largo: number; v: number; primero: number; cuantos: number; caja: [number, number, number, number] }[] = []; private bs!: GPUBuffer; /** 1 = en esta toma no se pinta: iba a taparle la lente a la camara */ private tapan!: Uint8Array; private ids!: Uint32Array; private activos!: Uint32Array; private nActivos = 0; /** a quiénes se les mueven los huesos en esta imagen */ private nMueven = 0; private mueven: Uint32Array | null = null; private visto!: Int32Array; private vez = 1; private vistas = new Map<WorldView, { base: number; macizo: Tanda[]; corta: Tanda[]; clara: Tanda[]; pies: [number, number] }>(); private pipes = new Map<string, GPURenderPipeline>(); private cubos: number[][] = [];

  constructor(private R: Renderer) {
    const { sto, smp, tex } = entry, F = 2, d = R.gpu.device; this.layout = layoutOf(R.gpu, 'gente', [sto(0), sto(1), sto(2, 1), { ...smp(3), visibility: F }, tex(4, 'float', '2d-array', F), tex(5, 'float', '2d-array', F)]); this.module = shader(d, SHARED_GROUND + '\n' + codigo, 'gente'); this.marco = d.createBuffer({ size: 32, usage: 72, label: 'gente: reloj' });
  }

  async load(loader: Loader) {
    const d = this.R.gpu.device, U = GPUBufferUsage, [p, c] = await Promise.all([loader.pack<Meta>('ciudad/gente.pack'), loader.pack('ciudad/ciudad.pack')]), M = this.meta = p.meta;
    const nada = new Float32Array(0), solo = !!this.sitios; if (!solo && !c.has('publico')) return;
    const [vb, ib, reposo, clips, suelo, puno, publico, sillas, parados, caminos, anda] = await Promise.all([p.bytes('vb'), p.bytes('ib'), p.get<Float32Array>('reposo'), p.bytes('clips'), p.get<Float32Array>('suelo'), p.get<Float32Array>('puno'), this.sitios ?? c.get<Float32Array>('publico'), solo || !c.has('sillas') ? nada : c.get<Float32Array>('sillas'), solo ? nada : p.get<Float32Array>('parados'), p.get<Float32Array>('caminos'), p.get<Float32Array>('anda')]);
    this.vb = bufferOf(d, vb, U.VERTEX, 'gente: puntos'); this.ib = bufferOf(d, ib, U.INDEX, 'gente: triangulos'); this.C = caminos;
    const F = this.junta(publico, parados, sillas, solo), E = solo ? [] : this.salen(anda), n = this.n = F.length / 9 + E.length; this.quietos = F.length / 9; if (!n) return;
    this.D = new Float32Array(n * DATOS); this.S = new Float32Array(n * 8); this.pasos = new Float64Array(E.length * 7); this.ids = new Uint32Array(n * 3); this.activos = new Uint32Array(n); this.tapan = new Uint8Array(n); this.reparte(F); this.reparteAndantes(E, anda);
    const tabla = new Float32Array([...M.clips.flat(), ...suelo]), huesos = d.createBuffer({ size: n * FILAS * 16, usage: U.STORAGE, label: 'gente: huesos' }); this.bp = bufferOf(d, this.D, U.STORAGE, 'gente'); this.bs = bufferOf(d, this.S, U.STORAGE | U.COPY_DST, 'gente: sitios'); this.ba = d.createBuffer({ size: Math.max(16, n * 4), usage: U.STORAGE | U.COPY_DST, label: 'gente: activos' }); this.bl = d.createBuffer({ size: Math.max(16, n * 12) * VISTAS, usage: U.STORAGE | U.COPY_DST, label: 'gente a la vista' });
    const de = (k: string) => Promise.all(M.modelos.map(m => p.bytes(k + m.nombre))), [colores, relieves] = await Promise.all([de('c_').then(f => this.R.textures.array(f, { kind: 'color', label: 'gente' })), de('n_').then(f => this.R.textures.array(f, { kind: 'normal', label: 'gente: relieve' }))]);
    const muestra = d.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 4, lodMaxClamp: 6 }), vista = (t: GPUTexture) => t.createView({ dimension: '2d-array' });
    this.group = d.createBindGroup({ layout: this.layout, label: 'gente', entries: [{ binding: 0, resource: { buffer: this.bp } }, { binding: 1, resource: { buffer: huesos } }, { binding: 2, resource: { buffer: this.bl } }, { binding: 3, resource: muestra }, { binding: 4, resource: vista(colores) }, { binding: 5, resource: vista(relieves) }] });
    // ---- los huesos, en la tarjeta
    const module = shader(d, this.claves() + mueve, 'gente: huesos'); this.calcula = await d.createComputePipelineAsync({ label: 'gente: huesos', layout: 'auto', compute: { module, entryPoint: 'mueve' } });
    const st = (a: ArrayBufferView, l: string) => bufferOf(d, a, U.STORAGE, 'gente: ' + l); this.grupoMueve = d.createBindGroup({ layout: this.calcula.getBindGroupLayout(0), label: 'gente: huesos', entries: [this.marco, this.bp, st(reposo, 'reposo'), st(clips, 'movimientos'), st(tabla, 'tabla'), this.bs, st(puno, 'puno'), this.ba, huesos].map((buffer, binding) => ({ binding, resource: { buffer } })) });
    // las de los reflejos tambien, y a la vez: pedidas al dibujar por primera vez paran el arranque
    const v = this.R.main, hacen: [WorldView, boolean | null][] = [[v, false], [v, true], [v, null]]; for (const target of ['mirror', 'cube'] as const) { const w: WorldView = { ...v, name: target, target, frontFace: 'cw' }; hacen.push([w, false], [w, true]); }
    await Promise.all(hacen.map(async ([w, corta]) => this.pipes.set(this.llave(w, corta), await d.createRenderPipelineAsync(this.receta(w, corta))))); this.mancha = await d.createRenderPipelineAsync({ label: 'gente: pies', layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.R.aroundLayout, this.layout] }), vertex: { module: this.module, entryPoint: 'gente_mancha_vs' }, primitive: { topology: 'triangle-list' }, depthStencil: { ...depthState(false), depthBias: 40, depthBiasSlopeScale: 1 }, fragment: { module: this.module, entryPoint: 'gente_mancha_fs', targets: [{ format: v.format!, blend: { color: { srcFactor: 'zero', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } }] } });
    this.R.before.push(enc => this.anda(enc)); this.ready = true;
  }
  /** Lo que el sombreador de huesos necesita saber de los nombres. */
  private claves(): string {
    const H = this.meta.huesos, i = (n: string) => H.indexOf(n), brazo = [0, 0], izq = [0, 0], tuerce = (f: (n: string) => number) => H.slice(0, 40).map(n => f(n).toFixed(3)).join(', '), alto = (n: string) => /Clavicle|Arm|arm|Hand|Finger/.test(n); H.slice(0, 40).forEach((n, k) => { if (n.startsWith('R ') && alto(n)) brazo[k >> 5] |= 1 << (k & 31); if (n.startsWith('L ') && alto(n)) izq[k >> 5] |= 1 << (k & 31); });
    return `const PADRES = array<i32, 47>(${this.meta.padres.join(', ')});\nconst BRAZO_D = vec2u(${brazo.map(b => (b >>> 0) + 'u').join(', ')});\nconst BRAZO_IZ = vec2u(${izq.map(b => (b >>> 0) + 'u').join(', ')});\nconst TROZOS = ${this.meta.clips.length}u;\nconst PIE_I = ${i('L Foot')}u; const PIE_D = ${i('R Foot')}u;\nconst CABEZA = ${i('Head')}u; const CUELLO = ${i('Neck')}u; const MANO_I = ${i('L Hand')}u; const MANO_D = ${i('R Hand')}u; const DEDO_I = ${i('L Finger0')}u; const DEDO_D = ${i('R Finger0')}u; const TRONCO = ${i('Spine2')}u; const BRAZO_I = ${i('L UpperArm')}u; const BRAZO_DE = ${i('R UpperArm')}u;\nconst ABRE = .17; const CIERRA = .9;\n`
      + `const TUERCE = array<f32, 40>(${tuerce(n => n === 'Spine' ? .14 : n === 'Spine1' ? .32 : n === 'Spine2' || alto(n) ? .48 : n === 'Neck' ? .74 : n === 'Head' ? 1 : 0)});\nconst TUERCE_FOTO = array<f32, 40>(${tuerce(n => n === 'Spine' ? .30 : n === 'Spine1' ? .65 : n === 'Spine2' || n === 'Neck' || n === 'Head' || alto(n) ? 1 : 0)});\n`;
  }

  /** Todos los que no andan, nueve numeros cada uno: x, y, z, rumbo, azar, fila (o que hace el parado: 1 escaparate, 2 cruce, 3 habla, 4 escucha), paraguas, talla y PUBLICO, PARADO o SENTADO. */
  private junta(publico: Float32Array, parados: Float32Array, sillas: Float32Array, solo: boolean): Float32Array {
    const F: number[] = [], malos = new Set(solo ? [] : this.meta.pared); for (let i = 0; i < publico.length / 8; i++) if (!malos.has(i)) F.push(...publico.subarray(i * 8, i * 8 + 8), PUBLICO); for (let i = 0; i < parados.length / 8; i++) F.push(...parados.subarray(i * 8, i * 8 + 8), PARADO);
    // de las sillas de una misma mesa se ocupan casi todas o ninguna
    const m = sillas.length / 4, mesa: number[] = [], cx = (i: number) => sillas[i * 4] + Math.sin(sillas[i * 4 + 3]) * .6, cy = (i: number) => sillas[i * 4 + 1] + Math.cos(sillas[i * 4 + 3]) * .6; for (let i = 0; i < m; i++) { let j = 0; while (j < i && Math.hypot(cx(i) - cx(j), cy(i) - cy(j)) > .55) j++; mesa[i] = j < i ? mesa[j] : i; if (azar(mesa[i], 61) < .56 && azar(i, 62) < .86) F.push(...sillas.subarray(i * 4, i * 4 + 4), azar(i, 63), 0, 0, .95 + .09 * azar(i, 64), SENTADO); }
    return new Float32Array(F);
  }
  /** Quien es cada uno, que hace y de que color va. Depende solo de la lista de sitios. */
  private reparte(S: Float32Array) {
    const M = this.meta, n = this.quietos, D = this.D, dist = (a: number, b: number) => Math.hypot(S[a * 9] - S[b * 9], S[a * 9 + 1] - S[b * 9 + 1]), puestos: number[][] = M.modelos.map(() => []), usos = M.modelos.map(() => 0), pisos: number[] = [], de: number[] = [], par: { i: number; piso: number }[] = [], colA: number[] = [], colB: number[] = [], mov = (s: string, k: string) => M.movimientos.indexOf(k) + (s === 'm' ? M.movimientos.length : 0);
    for (let i = 0; i < n; i++) {
      const o = i * 9, a = i * DATOS, tipo = S[o + 8], h = (k: number) => azar(i, k), cerca: number[] = []; for (let j = 0; j < n; j++) if (j !== i && dist(i, j) < 1.5) cerca.push(j);
      // ---- el que tenga su doble mas lejos, y si empatan el menos visto
      let m = 0, peor = 1e9; for (let k = 0; k < M.modelos.length; k++) { if (tipo === SENTADO && FALDA.includes(M.modelos[k].nombre)) continue; let p = usos[k] * .05 + azar(i * 31 + k, 5) * .12; for (const j of puestos[k]) p += 9 / (dist(i, j) ** 2 + .3); if (p < peor) { peor = p; m = k; } } puestos[m].push(i); const copia = usos[m]++, mod = M.modelos[m], sx = mod.sexo, detras = cerca.some(j => S[j * 9 + 5] > S[o + 5] && dist(i, j) < 1.15), ancho = cerca.length ? Math.min(...cerca.map(j => dist(i, j))) : 9;
      // ---- que hace: tranquilo y animado
      let cosa = NADA, quieto = 'quieto', animado = 'aplaude_a', papel = 0; const r = h(1), e = h(2);
      /** uno de la lista que no este haciendo ya alguien de al lado */ const otro = (L: string[], k: number, que: 'quieto' | 'animado') => { const v = Math.floor(h(k) * L.length); for (let z = 0; z < L.length; z++) { const m = L[(v + z) % L.length]; if (!cerca.some(j => j < i && this.reparto[j][que] === m)) return m; } return L[v]; };
      if (tipo === SENTADO) quieto = animado = otro(['mesa_a', 'mesa_b', 'mesa_c', 'silla_b', 'mesa_a', 'silla_a', 'silla_c'], 2, 'quieto');
      else if (tipo === PARADO) { const q = S[o + 5]; if (S[o + 6] > .5) { cosa = PARAGUAS; quieto = e < .5 ? 'paraguas_a' : 'paraguas_b'; } else if (q > 2) quieto = q === 3 ? 'charla' : 'escucha'; else if (r < .22) { cosa = MOVIL; quieto = 'movil'; } else quieto = otro(['mira', 'quieto', 'espera', 'mira'], 2, 'quieto'); animado = quieto; }
      else if (S[o + 6] > .5) { cosa = PARAGUAS; quieto = (sx === 'f' ? !detras && e < .4 : e < .5) ? 'paraguas_b' : 'paraguas_a'; animado = h(3) < .5 ? 'saluda_a' : 'anima_b'; }
      else if (r < .05) { cosa = MOVIL; quieto = animado = 'movil'; } else if (r < .21) { cosa = FOTO; quieto = 'foto_baja'; animado = 'foto'; }
      else {
        const c = ['quieto', 'mira', 'charla', 'escucha', ancho > .62 ? 'espera' : 'mira', 'quieto']; quieto = otro(c, 2, 'quieto'); const f = sx === 'f' ? ['anima_a', 'anima_c', 'anima_d', 'aplaude_a', 'aplaude_b', 'saluda_a', 'saluda_b', 'anima_b'] : ['anima_a', 'anima_c', 'anima_d', 'aplaude_a', 'aplaude_b', 'saluda_b', 'saluda_b', 'anima_b']; animado = otro(f, 3, 'animado');
        if (r < .38) { cosa = BANDERIN; animado = otro(['saluda_a', 'anima_c', 'anima_b', 'anima_a'], 3, 'animado'); quieto = 'bandera'; } papel = animado.startsWith('anima') || animado.startsWith('saluda_b') ? 1 : 0;
      }
      this.reparto.push({ modelo: m, cosa, quieto, animado, tipo });
      // ---- los paraguas que se tocan van a alturas distintas, y por encima de la cabeza del vecino
      let piso = 0, tela = 0, sube = 0; if (cosa === PARAGUAS) { const vec = par.filter(q => dist(q.i, i) < 1.08); while (vec.some(q => q.piso === piso)) piso++; par.push({ i, piso }); tela = Math.floor(h(7) * TELAS.length); sube = Math.min(piso, 3) * .165 + h(8) * .03; } pisos[i] = piso; de[i] = tela;
      // ---- lo que le tapan los vecinos, por cada lado del mundo
      const t = [0, 0, 0, 0]; let junto = 0; for (const j of cerca) { const x = S[j * 9] - S[o], y = S[j * 9 + 1] - S[o + 1], l = Math.hypot(x, y), f = Math.min(1, .5 / l) ** 1.3 * .72, q = [x, -x, y, -y]; for (let k = 0; k < 4; k++) { const c = Math.max(0, q[k] / l); t[k] = 1 - (1 - t[k]) * (1 - f * c * c); } junto = 1 - (1 - junto) * (1 - f * .45); }
      // ---- colores: el primero de cada uno va como vino; nadie lleva lo mismo que el de al lado
      const [ca, cb] = this.viste(a, i, m, copia > 0, cerca.map(j => colA[j]), cerca.map(j => colB[j])), [hex, ver] = TELAS[tela], eje = EJE[sx + quieto] ?? [0, 0, 1], gira = cosa === BANDERIN ? Math.PI + h(25) - .5 : h(25) * 6.283; colA[i] = ca; colB[i] = cb;         // la tela del banderin, hacia fuera
      D.set([S[o], S[o + 1], S[o + 2], S[o + 3], S[o + 7], m, h(21), h(22), mov(sx, quieto), mov(sx, animado), h(23) * 60, h(24) * 60, cosa, sube, cosa === PARAGUAS ? (h(9) < .07 ? 1 : h(9) < .13 ? 2 : 0) : 0, junto, ...t, ...eje, gira, sx === 'm' ? 1 : 0, papel, .92 + .16 * h(26), h(27) * .9 - .45], a);
      D.set([...lin(hex), ver, tipo], a + 56); this.S.set(S.subarray(o, o + 4), i * 8);
    }
  }
  /** Colores de la ropa y del pelo en los datos de uno (a), distintos de los de quien tiene cerca. */
  private viste(a: number, i: number, modelo: number, copia: boolean, otrosA: number[], otrosB: number[]): [number, number] {
    const mod = this.meta.modelos[modelo], D = this.D, h = (k: number) => azar(i, k), elige = (P: string[], m: RGB, k: number, otros: number[], lo: number, hi: number) => { if (!luz(m)) return -1; let v = Math.floor(h(k) * P.length); for (let z = 0; z < P.length; z++, v = (v + 5) % P.length) { const g = luz(lin(P[v])) / luz(m); if (g > lo && g < hi && !otros.includes(v)) return v; } return -1; };
    const ca = copia ? elige(ARRIBA, mod.arriba, 11, otrosA, .10, 4.5) : -1, cb = copia && h(12) < .85 ? elige(ABAJO, mod.abajo, 13, otrosB, .2, 5) : -1, pelos = mod.nombre === 'Female_Adult_06' ? PANUELO : PELO, cp = copia && h(14) < .75 && mod.nombre !== 'Male_Adult_06' /* con barba: no casaria */ ? elige(pelos, mod.pelo, 15, [], .03, 5) : -1;
    D.set(ca < 0 ? IGUAL : tinte(mod.arriba, lin(ARRIBA[ca]), .3), a + 28); D.set(cb < 0 ? IGUAL : tinte(mod.abajo, lin(ABAJO[cb]), .45), a + 40); D.set(cp < 0 ? [1, 1, 1, 0] : [...lin(pelos[cp]), 1 / luz(mod.pelo)], a + 52); return [ca, cb];
  }

  /** Quien sale a andar: por cada camino, solos o en parejas. Todos al mismo paso de media, y cada uno se adelanta y se retrasa hasta 1,2 metros: asi lleva su ritmo (hasta un 12 % mas o menos) y nadie alcanza a nadie. */
  private salen(anda: Float32Array): { ruta: number; s: number; lado: number }[] {
    const M = this.meta, E: { ruta: number; s: number; lado: number }[] = [], C = this.C; void anda;
    M.caminos.forEach((c, k) => {
      const caja: [number, number, number, number] = [1e9, 1e9, -1e9, -1e9]; for (let i = c.de; i < c.de + c.n; i++) { caja[0] = Math.min(caja[0], C[i * 4]); caja[1] = Math.min(caja[1], C[i * 4 + 1]); caja[2] = Math.max(caja[2], C[i * 4]); caja[3] = Math.max(caja[3], C[i * 4 + 1]); }
      const primero = E.length; let s = azar(k, 70) * 20; for (let j = 0; s < c.largo - 5; j++) { const q = k * 4096 + j; if (azar(q, 72) < .27) E.push({ ruta: k, s, lado: -1 }, { ruta: k, s, lado: 1 }); else E.push({ ruta: k, s, lado: 0 }); s += 4 + 22 * azar(q, 73); }
      this.rutas.push({ ...c, v: 1.15 + .24 * azar(k, 71), primero, cuantos: E.length - primero, caja });
    }); return E;
  }
  private reparteAndantes(E: { ruta: number; s: number; lado: number }[], anda: Float32Array) {
    const M = this.meta, K = M.movimientos.length, D = this.D; let ultimos: number[] = [], ruta = -1, A: number[] = [], B: number[] = []; for (const r of this.rutas) r.primero += this.quietos;
    // la de la tunica larga no anda: el pantalon le asoma por la tela a cada paso
    E.forEach((e, k) => {
      const i = this.quietos + k, a = i * DATOS, h = (q: number) => azar(i, q); if (e.ruta !== ruta) { ruta = e.ruta; ultimos = []; A = []; B = []; }
      let m = Math.floor(h(5) * M.modelos.length); while (ultimos.includes(m) || M.modelos[m].nombre === 'Female_Adult_06') m = (m + 1) % M.modelos.length; ultimos = [m, ...ultimos].slice(0, 12);
      const mod = M.modelos[m], sx = mod.sexo, talla = .94 + .11 * h(20), v = this.rutas[ruta].v, mov = (c: string) => M.movimientos.indexOf(c) + (sx === 'm' ? K : 0);
      // el paso que a esta velocidad le sale mas natural, o el segundo
      const natural = (c: string) => anda[m * K + M.movimientos.indexOf(c)] * talla * 30 / M.clips[mov(c)][1], clip = ['anda_a', 'anda_b', 'anda_c', 'anda_d'].sort((x, y) => Math.abs(natural(x) - v) - Math.abs(natural(y) - v))[h(3) < .6 ? 0 : 1];
      const r = h(1), cosa = e.lado > 0 ? (r < .22 && this.reparto[i - 1].cosa !== PARAGUAS ? PARAGUAS : NADA) : r < .40 ? PARAGUAS : e.lado === 0 && r < .52 ? MOVIL : NADA, encima = cosa === PARAGUAS ? 'paraguas_a' : cosa === MOVIL ? 'movil' : clip, [hex, ver] = TELAS[Math.floor(h(7) * TELAS.length)], eje = EJE[sx + encima] ?? [0, 0, 1];
      this.reparto.push({ modelo: m, cosa, quieto: clip, animado: encima, tipo: ANDA }); const [ca, cb] = this.viste(a, i, m, h(16) < .9, A, B); A = [ca, ...A].slice(0, 4); B = [cb, ...B].slice(0, 2);
      D.set([0, 0, 0, 0, talla, m, h(21), h(22), mov(clip), mov(encima), 0, h(24) * 60, cosa, ruta % 2 * .165 + (e.lado > 0 ? .33 : 0) + h(8) * .03, cosa === PARAGUAS ? (h(9) < .07 ? 1 : h(9) < .13 ? 2 : 0) : 0, 0, 0, 0, 0, 0, ...eje, h(25) * 6.283, sx === 'm' ? 1 : 0, 0, .92 + .16 * h(26), 0], a); D.set([...lin(hex), ver, ANDA], a + 56);
      const g = i - (e.lado > 0 ? 1 : 0), va = .8 + .4 * azar(g, 74); this.pasos.set([e.s, anda[m * K + M.movimientos.indexOf(clip)] * talla, e.lado || (h(17) - .5) * .9, e.lado * .45, va, v * (.06 + .06 * azar(g, 75)) / va, azar(g, 76) * 6.283], k * 7);
    });
  }
  /** Pone a un andante en su sitio del segundo t. Devuelve si se le ve desde el circuito. */
  private anda_(i: number, r: { de: number; n: number; largo: number; v: number }, t: number): boolean {
    const C = this.C, S = this.S, P = this.pasos, q = (i - this.quietos) * 7, o = i * 8, n = r.n; let s = P[q] + r.v * t + P[q + 4] * Math.sin(P[q + 5] * t + P[q + 6]), u = 0, j = 0, f = 0; const busca = () => { u = s / r.largo; u = (u - Math.floor(u)) * n; j = Math.min(Math.floor(u), n - 1); f = u - j; }; busca(); let b = r.de + j, c = r.de + (j + 1) % n; if (!C[b * 4 + 3]) return false;
    const lado = P[q + 2]; let k = 0; if (lado) { k = C[b * 4 + 2] + (C[c * 4 + 2] - C[b * 4 + 2]) * f; s += P[q + 3] * (1 - k); busca(); b = r.de + j; c = r.de + (j + 1) % n; }        // donde no caben dos, uno detras del otro
    const a = r.de + (j + n - 1) % n, d = r.de + (j + 2) % n, dx = (C[c * 4] - C[a * 4]) * (1 - f) + (C[d * 4] - C[b * 4]) * f, dy = (C[c * 4 + 1] - C[a * 4 + 1]) * (1 - f) + (C[d * 4 + 1] - C[b * 4 + 1]) * f, l = Math.hypot(dx, dy) || 1, w = lado * k * .33 / l, z = s / P[q + 1];
    S[o] = C[b * 4] + (C[c * 4] - C[b * 4]) * f + dy * w; S[o + 1] = C[b * 4 + 1] + (C[c * 4 + 1] - C[b * 4 + 1]) * f - dx * w; S[o + 2] = .14; S[o + 3] = Math.atan2(dx, dy); S[o + 4] = z - Math.floor(z); return true;
  }

  private llave(v: WorldView, corta: boolean | null) { return `${v.format} ${v.frontFace} ${v.target} ${corta}`; }
  /** corta: con agujeros (mechones, tela que deja ver en los reflejos); null: tela transparente, encima de todo lo demas */
  private receta(v: WorldView, corta: boolean | null): GPURenderPipelineDescriptor {
    const d = this.R.gpu.device, module = this.module, A = (format: GPUVertexFormat, offset: number, shaderLocation: number) => ({ format, offset, shaderLocation }); return { label: `gente ${v.name}`, layout: d.createPipelineLayout({ bindGroupLayouts: [this.R.frameLayout, this.R.aroundLayout, this.layout] }), vertex: { module, entryPoint: 'gente_vs', buffers: [{ arrayStride: 32, attributes: [A('float32x3', 0, 0), A('snorm16x2', 12, 1), A('unorm16x2', 16, 2), A('uint8x4', 20, 3), A('unorm8x4', 24, 4), A('uint8x4', 28, 5)] }] },
      primitive: { topology: 'triangle-list', cullMode: 'none', frontFace: v.frontFace }, depthStencil: depthState(corta !== null), ...(v.format ? { fragment: { module, entryPoint: corta === null ? 'gente_clara_fs' : (corta ? 'gente_corta_' : 'gente_') + (v.target === 'main' ? 'fs' : 'lejos'), targets: [{ format: v.format, ...(corta === null ? { blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } } : {}) }] } } : {}) };
  }

  /** En cada corte de las camaras de fuera: quien vaya a pasar pegado a la lente en los segundos que dura una toma no sale en ella. Se decide aqui y vale hasta el corte siguiente, asi que nadie aparece ni desaparece a la vista. */
  private despeja(i: FrameInput) {
    const T = this.tapan, S = this.S, e = i.camera, a = i.state, x = e[12], y = e[13], cx = a?.x ?? i.car[12], cy = a?.y ?? i.car[13], vx = a?.vx ?? i.car[4] * i.speed, vy = a?.vy ?? i.car[5] * i.speed; T.fill(0);
    if (i.cockpit || i.near !== undefined || e[14] > 3 || Math.hypot(cx - x, cy - y) < 4) return;                 // conduciendo no, ni desde un dron, ni con la camara sujeta al coche
    const cerca = (j: number, r: number) => { const dx = S[j * 8] - x, dy = S[j * 8 + 1] - y; return dx * dx + dy * dy < r * r; };
    /** entre la lente y el coche, este donde este en esos segundos */ const delante = (j: number) => { const dx = S[j * 8] - x, dy = S[j * 8 + 1] - y; for (let t = 0; t <= TOMA; t += .2) { const ux = cx + vx * t - x, uy = cy + vy * t - y, l = Math.hypot(ux, uy) || 1; if (dx * ux + dy * uy > 0 && Math.abs(dx * uy - dy * ux) / l < .8) return true; } return false; };
    for (let j = 0; j < this.quietos; j++) if (cerca(j, 3) || (cerca(j, 5) && (this.D[j * DATOS + 60] !== PUBLICO || delante(j)))) T[j] = 1;
    for (const r of this.rutas) { const b = r.caja; if (Math.max(b[0] - x, x - b[2], b[1] - y, y - b[3]) > 5) continue; for (let j = r.primero; j < r.primero + r.cuantos; j++) for (let t = 0; t <= TOMA && !T[j]; t += .2) if (this.anda_(j, r, i.mundo + t) && cerca(j, 5)) T[j] = 1; }
  }

  prepare(i: FrameInput) {
    if (!this.ready) return; const c = this.coche, m = this.marcoD, e = i.camera, D = this.D, S = this.S, t = i.mundo, cx = e[12], cy = e[13], a = i.state, vx = a?.vx ?? i.car[4] * i.speed, vy = a?.vy ?? i.car[5] * i.speed; m[0] = c?.[0] ?? a?.x ?? i.car[12]; m[1] = c?.[1] ?? a?.y ?? i.car[13]; m[2] = c?.[2] ?? a?.z ?? i.car[14]; m[3] = c?.[3] ?? Math.hypot(vx, vy); m[4] = t; m[5] = vx; m[6] = vy; this.R.gpu.queue.writeBuffer(this.marco, 0, m);
    if (i.cut) this.despeja(i); const T = this.tapan;
    let k = 0; for (let j = 0; j < this.quietos; j++) if (!T[j] && Math.hypot(S[j * 8] - cx, S[j * 8 + 1] - cy) < (D[j * DATOS + 60] === PUBLICO ? LEJOS + 10 : LEJOS_CALLE) * this.alcance) this.activos[k++] = j;
    let lo = this.n, hi = -1; for (const r of this.rutas) { const b = r.caja; if (Math.hypot(Math.max(b[0] - cx, cx - b[2], 0), Math.max(b[1] - cy, cy - b[3], 0)) > LEJOS_CALLE * this.alcance) continue; for (let j = r.primero; j < r.primero + r.cuantos; j++) if (!T[j] && this.anda_(j, r, t) && Math.hypot(S[j * 8] - cx, S[j * 8 + 1] - cy) < LEJOS_CALLE * this.alcance) { this.activos[k++] = j; if (j < lo) lo = j; if (j > hi) hi = j; } }
    if (hi >= lo) this.R.gpu.queue.writeBuffer(this.bs, lo * 32, S as BufferSource, lo * 8, (hi - lo + 1) * 8); this.nActivos = k;
    // en una tarjeta floja, a quien está lejos se le mueven una imagen sí y otra no; a quien acaba de entrar, siempre
    let L = this.activos, q = k; if (this.R.gpu.floja) { const B = this.mueven ??= new Uint32Array(this.n), V = this.visto ??= new Int32Array(this.n), z = ++this.vez; q = 0; for (let a = 0; a < k; a++) { const j = this.activos[a]; if (V[j] === z - 1 && Math.hypot(S[j * 8] - cx, S[j * 8 + 1] - cy) > 12) continue; V[j] = z; B[q++] = j; } L = B; }
    this.nMueven = q; if (q) this.R.gpu.queue.writeBuffer(this.ba, 0, L as BufferSource, 0, q);
  }
  private anda(enc: GPUCommandEncoder) { if (!this.ready || !this.nMueven) return; const p = enc.beginComputePass({ label: 'gente: huesos', timestampWrites: this.R.timer.pass('gente: huesos') }); p.setPipeline(this.calcula); p.setBindGroup(0, this.grupoMueve); p.dispatchWorkgroups(this.nMueven); p.end(); }

  cull(_: GPUCommandEncoder, v: WorldView) {
    if (!this.ready) return; let q = this.vistas.get(v); if (!q) { if (this.vistas.size >= VISTAS) return; this.vistas.set(v, q = { base: this.vistas.size * this.n * 3, macizo: [], corta: [], clara: [], pies: [0, 0] }); } q.pies[1] = 0; q.macizo.length = q.corta.length = q.clara.length = 0; if (v.target === 'shadow') return;
    const f = v.data.f, [cx, cy, cz] = v.data.pos, D = this.D, S = this.S, M = this.meta, cara = v.target === 'main', baja = cara ? 0 : v.target === 'mirror' ? 2 : 3, lejos = cara ? LEJOS * this.alcance : v.target === 'mirror' ? 60 : 38, zoom = v.data.lens.tanX / .6, K = M.modelos.length * 4, B = this.cubos; for (let k = 0; k < K + 9; k++) (B[k] ??= []).length = 0;
    for (let a = 0; a < this.nActivos; a++) {
      const i = this.activos[a], o = i * DATOS, x = S[i * 8] - cx, y = S[i * 8 + 1] - cy, z = S[i * 8 + 2] + 1.1 - cz, r = Math.hypot(x, y, z); if (r > lejos || (cara && Math.hypot(x, y) < .42 && Math.abs(z) < 1.2)) continue;       // con la camara libre dentro de alguien, ese no se pinta
      let fuera = false; for (let p = PLANOS; p < PLANOS + 20 && !fuera; p += 4) fuera = f[p] * x + f[p + 1] * y + f[p + 2] * z + f[p + 3] < -1.45; if (fuera) continue;
      const e = r * zoom, l = Math.max(baja, e < NIVEL[0] ? 0 : e < NIVEL[1] ? 1 : e < NIVEL[2] ? 2 : 3), cosa = D[o + 12]; B[D[o + 5] * 4 + l].push(i); if (cosa === PARAGUAS) B[K + (e < 11 && cara ? 0 : e < 45 ? 1 : 2) + (cara && D[o + 59] > 0 ? 6 : 0)].push(i); else if (cosa === BANDERIN && e < 90) B[K + (e < 16 && cara ? 3 : 4)].push(i); else if (cosa && cosa !== BANDERIN && e < 32 && cara) B[K + 5].push(i);
    }
    let k = 0, tri = 0; for (let j = 0; j < K + 9; j++) { const b = B[j]; if (!b.length) continue; const N = j < K ? M.modelos[j >> 2].niveles[j & 3] : j < K + 3 ? M.cosas.paraguas[j - K] : j < K + 5 ? M.cosas.banderin[j - K - 3] : j < K + 6 ? M.cosas.movil[0] : M.cosas.paraguas[j - K - 6], t = { n: N, de: q.base + k, cuantas: b.length }; if (j >= K + 6) q.clara.push(t); else if (j >= K && j < K + 3) q.corta.push(t); else { q.macizo.push(t); if (N[2]) q.corta.push(t); } tri += (N[1] + N[2]) / 3 * b.length; for (const i of b) this.ids[k++] = i; }
    if (cara) { const de = k; for (let a = 0; a < this.nActivos; a++) { const i = this.activos[a]; if (Math.hypot(S[i * 8] - cx, S[i * 8 + 1] - cy) * zoom < CONTACTO) this.ids[k++] = i; } q.pies[0] = q.base + de; q.pies[1] = k - de; }
    if (cara) this.triangulos = tri; if (k) this.R.gpu.queue.writeBuffer(this.bl, q.base * 4, this.ids as BufferSource, 0, k);
  }
  private monta(pass: GPURenderPassEncoder, v: WorldView, corta: boolean | null) { const k = this.llave(v, corta); let p = this.pipes.get(k); if (!p) this.pipes.set(k, p = this.R.gpu.device.createRenderPipeline(this.receta(v, corta))); pass.setPipeline(p); pass.setBindGroup(1, v.around); pass.setBindGroup(2, this.group); pass.setVertexBuffer(0, this.vb); pass.setIndexBuffer(this.ib, 'uint16'); }
  draw(pass: GPURenderPassEncoder, v: WorldView) {
    const q = this.vistas.get(v); if (!this.ready || !q?.macizo.length || v.target === 'shadow') return; const P = this.meta.cosas.paraguas;
    for (const corta of [false, true]) { this.monta(pass, v, corta); for (const t of corta ? q.corta : q.macizo) { const todo = !corta || P.includes(t.n); pass.drawIndexed(todo ? t.n[1] : t.n[2], t.cuantas, t.n[0] + (todo ? 0 : t.n[1]), t.n[3], t.de); } }
  }
  /** La sombra de los pies en el suelo y los paraguas transparentes, cuando ya esta pintado lo de detras. */
  late(pass: GPURenderPassEncoder, v: WorldView) {
    const q = this.vistas.get(v); if (!this.ready || !q || v.target !== 'main') return; if (q.pies[1]) { pass.setPipeline(this.mancha); pass.setBindGroup(1, v.around); pass.setBindGroup(2, this.group); pass.draw(18, q.pies[1], 0, q.pies[0]); }
    if (!q.clara.length) return; this.monta(pass, v, null); for (const t of q.clara) pass.drawIndexed(t.n[1], t.cuantas, t.n[0], t.n[3], t.de);
  }
}
