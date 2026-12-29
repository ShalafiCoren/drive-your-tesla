/** Cuando la tarjeta gráfica se para a mitad: Windows la reinicia si un trabajo suyo no acaba, y el navegador pierde todo lo que había en ella.
 *  El juego vuelve solo, por lo más bajo y en el mismo sitio, y este navegador se acuerda la próxima vez. Si también ahí se para, no insiste: lo dice. */

/** Lo que se queda en el navegador: que con esta tarjeta hay que ir con cuidado. No dice nada de quien juega. */
const RECUERDA = 'conduce-tesla.tarjeta';
/** Dura lo que dure la página abierta: dónde se estaba. */
const VUELVE = 'conduce.vuelve';
/** veces seguidas que se vuelve solo, y minutos en los que cuentan como seguidas */
const VECES = 2, SEGUIDAS = 10;
/** horas que se acuerda de una tarjeta de las buenas que se paró una sola vez: seguramente no fue por el juego */
const PERDONA = 24;

/** Dónde se estaba. conduce = con el coche en la mano; vueltas = las de la carrera, 0 de paseo; s, d = metros por el circuito y hacia un lado */
export interface Vuelta { conduce: boolean; vueltas: number; s: number; d: number }
interface Papel extends Vuelta { n: number; t: number; hecha: boolean }
interface Nota { veces: number; cuando: number }

const lee = <T>(caja: () => Storage, k: string): T | null => { try { return JSON.parse(caja().getItem(k) || 'null'); } catch { return null; } };
const pon = (caja: () => Storage, k: string, v: unknown) => { try { caja().setItem(k, v === null ? '' : JSON.stringify(v)); return true; } catch { return false; } };
const casa = () => localStorage, rato = () => sessionStorage;

/** ¿Hay que salir por lo más bajo? floja = la tarjeta es de las que ya de por sí van justas. */
export function porLoBajo(floja: boolean): boolean { const q = lee<Nota>(casa, RECUERDA); return !!q && (floja || q.veces >= 2 || Date.now() - q.cuando < PERDONA * 36e5); }
/** Alguien ha elegido la calidad a mano: manda él. */
export function olvida() { if (lee(casa, RECUERDA)) pon(casa, RECUERDA, null); }

/** Se ha parado. Apunta dónde se estaba; false = ya van demasiadas seguidas, o no se puede apuntar: no hay que volver solo. */
export function apunta(v: Vuelta): boolean {
  const q = lee<Nota>(casa, RECUERDA); pon(casa, RECUERDA, { veces: (q?.veces ?? 0) + 1, cuando: Date.now() } satisfies Nota); const p = lee<Papel>(rato, VUELVE), n = p && Date.now() - p.t < SEGUIDAS * 6e4 ? p.n + 1 : 1; if (n > VECES) return false;
  return pon(rato, VUELVE, { conduce: v.conduce, vueltas: v.vueltas, s: Math.round(v.s * 10) / 10, d: Math.round(v.d * 100) / 100, n, t: Date.now(), hecha: false } satisfies Papel) && lee<Papel>(rato, VUELVE)?.n === n;
}
/** Al cargar: ¿se viene de una caída? Se contesta una sola vez. */
export function vuelta(): Vuelta & { n: number } | null { const p = lee<Papel>(rato, VUELVE); if (!p || p.hecha) return null; pon(rato, VUELVE, { ...p, hecha: true }); return p; }
