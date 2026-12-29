/** Los ajustes: qué filas tiene la página, qué valores valen y dónde se guardan de una vez para otra. */
import { DEFAULT_SETTINGS, type Settings } from '../types';
import { MUNDO } from '../render/mundo';
import { ACABADOS, PINTURAS, RUEDAS, VERSIONES } from './coche';
import { entre } from './textos';

const CLAVE = 'conduce.ajustes';
/** La primera vez el coche sale vestido con el wrap mejor votado: es el que lleva también la foto de carga. Si se elige «Sin wrap», se guarda y se respeta. */
const ESTRENO = 'caracol-y-caballero';
/** La calidad y la nitidez las mide el juego al arrancar hasta que alguien las elige. Hasta entonces no se guardan: si el ordenador estaba ocupado ese día, se quedarían mal para siempre. */
let propias = false;
export const chosen = () => propias;

interface Base { clave: keyof Settings; nombre: string; ayuda: string; grupo?: string }
export interface Opciones extends Base { tipo: 'opciones'; valores: [valor: any, texto: string][] }
/** min es la raya vacía y max la llena. Si el número va al revés que lo que se lee, min es el mayor y el paso, negativo. */
export interface Escala extends Base { tipo: 'escala'; min: number; max: number; paso: number; texto(v: number): string }
export type Fila = Opciones | Escala;

const opciones = (clave: keyof Settings, nombre: string, valores: [any, string][], ayuda: string, grupo?: string): Opciones => ({ tipo: 'opciones', clave, nombre, valores, ayuda, grupo });
const escala = (clave: keyof Settings, nombre: string, min: number, max: number, paso: number, texto: (v: number) => string, ayuda: string, grupo?: string): Escala => ({ tipo: 'escala', clave, nombre, min, max, paso, texto, ayuda, grupo });
const ciento = (v: number) => v < .005 ? 'Nada' : Math.round(v * 100) + ' %';

/** Solo donde se conduce por cualquier sitio y conducen niños. */
const PASEO: Fila[] = !MUNDO.libre ? [] : [
  opciones('tope', 'Velocidad máxima', [[30, '30'], [50, '50'], [90, '90'], [-1, 'Calle'], [0, 'Libre']], 'El coche no pasa de aquí aunque se pise a fondo. «Calle» es el límite de cada una.', 'Para los niños'),
  opciones('golpes', 'Golpes', [['flojos', 'Flojos'], ['reales', 'De verdad']], 'Con golpes flojos el coche casi no se abolla y no pierde piezas.'),
  opciones('carril', 'Ayuda para no salirse', [[false, 'No'], [true, 'Sí']], 'El coche tiende a quedarse en su carril y frena antes de las curvas. Quien gira, manda.'),
];
export const FILAS: Fila[] = [...PASEO,
  opciones('accel', 'Aceleración', [['relajada', 'Relax'], ['estandar', 'Estándar'], ['insana', 'Insane']], 'Insane es el modo de la Performance; las otras dos versiones dan lo mismo que en Estándar.', 'Conducción'),
  opciones('steering', 'Dirección', [['confort', 'Suave'], ['estandar', 'Estándar'], ['deportiva', 'Deportiva']], 'Cuánto pesa el volante.'),
  opciones('stop', 'Al soltar el acelerador', [['mantener', 'Se para'], ['avanzar', 'Avanza despacio']], '«Se para» es conducir con un solo pedal: frena recuperando energía y se queda quieto.'),
  escala('track', 'Ayudas', 1, 0, -.1, v => v < .05 ? 'Todas' : v > .95 ? 'Ninguna' : Math.round((1 - v) * 100) + ' %', 'Control de tracción y de estabilidad. Con menos, el coche se mueve más, como en el modo Pista.'),
  escala('steeringHelp', 'Ayuda al volante', 0, 1, .1, ciento, 'Contravolantea un poco por ti. Con volante de verdad, mejor nada.'),
  opciones('units', 'Unidades', [['km/h', 'km/h'], ['mph', 'mph']], 'Velocidad y distancias.', 'Marcador'),
  opciones('hud', 'Marcador', [[true, 'A la vista'], [false, 'Escondido']], 'También con la tecla H mientras conduces.'),
  opciones('rain', 'Tiempo', [[0, 'Ha llovido'], [.45, 'Llovizna'], [.9, 'Lluvia']], 'El suelo está mojado siempre. Con lluvia se la ve caer, y los limpias se ponen solos.', 'Imagen'),
  opciones('quality', 'Calidad', [['low', 'Baja'], ['medium', 'Media'], ['high', 'Alta'], ['ultra', 'Ultra']], 'Reflejos, luces y detalle de la ciudad. Si no la tocas, el juego elige la que aguanta esta tarjeta.'),
  opciones('maxPixels', 'Nitidez', [[1280, '1280'], [1600, '1600'], [1920, '1920'], [2560, '2560'], [3840, '4K']], 'Píxeles del lado largo de la imagen. Es lo primero que hay que bajar si va a tirones.'),
  escala('motionBlur', 'Desenfoque', 0, 1, .1, ciento, 'Lo que se mueve deja estela, como en una cámara.'),
  escala('fov', 'Campo de visión', 50, 90, 4, v => v + '°', 'Más grados enseñan más calle y dan más sensación de velocidad.'),
  escala('cameraShake', 'Temblor', 0, 1, .1, ciento, 'La cámara nota los baches.'),
  escala('grain', 'Grano', 0, 1, .1, ciento, 'Grano de película sobre la imagen.'),
  escala('volume', 'Volumen', 0, 1, .1, ciento, 'Todo lo que suena.', 'Sonido'),
  escala('engineVolume', 'Motor', 0, 1, .1, ciento, 'El silbido eléctrico.'),
  escala('effectsVolume', 'Calle', 0, 1, .1, ciento, 'Neumáticos, agua y viento.'),
].filter(f => !MUNDO.libre || f.clave !== 'rain');

/** ¿Vale este valor para este ajuste? Lo que no se reconoce, o viene roto, se ignora. */
const LISTAS: Partial<Record<keyof Settings, any[]>> = { version: VERSIONES.map(v => v.id), paint: PINTURAS.map(p => p.id), wheels: RUEDAS.map(r => r.id), finish: ACABADOS.map(a => a.id) };
function vale(k: keyof Settings, v: any): boolean {
  if (k === 'wrap') return typeof v === 'string' && /^[a-z0-9-]{0,70}$/.test(v); if (LISTAS[k]) return LISTAS[k]!.includes(v);
  const f = FILAS.find(q => q.clave === k); return !!f && (f.tipo === 'opciones' ? f.valores.some(o => o[0] === v) : typeof v === 'number' && v >= Math.min(f.min, f.max) && v <= Math.max(f.min, f.max));
}

/** Los ajustes de la última vez, o los de fábrica. */
export function loadSettings(): Settings {
  const s: any = { ...DEFAULT_SETTINGS, wrap: ESTRENO, ...MUNDO.ajustes };
  try { const o = JSON.parse(localStorage.getItem(CLAVE) ?? '{}'); propias = 'quality' in o || 'maxPixels' in o; for (const k in s) if (k in o && vale(k as keyof Settings, o[k])) s[k] = o[k]; } catch { /* ventana privada */ }
  return s;
}
/** antes = cómo estaban: así se sabe si alguien acaba de elegir la calidad o la nitidez */
export function saveSettings(s: Settings, antes = s) {
  propias ||= s.quality !== antes.quality || s.maxPixels !== antes.maxPixels; const { quality, maxPixels, ...resto } = s; try { localStorage.setItem(CLAVE, JSON.stringify(propias ? s : resto)); } catch { /* ventana privada */ }
}

/** Un paso a la izquierda o a la derecha. Las opciones se paran en los extremos. */
export function cambia(s: Settings, f: Fila, hacia: number): Settings {
  const v: any = s[f.clave]; if (f.tipo === 'opciones') { const i = f.valores.findIndex(o => o[0] === v); return { ...s, [f.clave]: f.valores[entre(i + hacia, 0, f.valores.length - 1)][0] }; }
  return { ...s, [f.clave]: entre(Math.round((Math.round(v / f.paso) + hacia) * f.paso * 1000) / 1000, Math.min(f.min, f.max), Math.max(f.min, f.max)) + 0 };      // + 0: que no salga un -0
}
