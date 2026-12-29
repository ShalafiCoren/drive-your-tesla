/** Lo que decide el juego sobre el sonido, sin Web Audio: qué señal toca en esta imagen, desde dónde se oye y a qué volumen. Lo usan src/app/sound.ts y las pruebas. */
import type { CameraMode, HudState, Phase } from '../types.ts';
import type { BEEPS } from './controls.ts';

export type BeepKind = keyof typeof BEEPS;
/** Lo que pasa detrás del cartel de la meta se oye más bajo. En el menú, entero: el coche está parado y solo se oye la calle. */
export const BEHIND: Partial<Record<Phase, number>> = { menu: 1, finish: .7 };
/** La repetición mete a veces la cámara dentro del coche: entonces se oye como dentro. */
export const heardFrom = (v: { mode: CameraMode; shot?: string }): CameraMode => v.mode === 'trackside' && v.shot === 'cabin' ? 'cockpit' : v.mode;

/** Un toque por cada semáforo rojo que se enciende, otro distinto al apagarse; sector, vuelta, mejor vuelta y llegada. */
export class Signals {
  private phase: Phase | '' = ''; private reds = 0; private green = 0; private splits = 0; private last: number | null = null; private best: number | null = null;
  next(salida: ArrayLike<number> | undefined, hud: Pick<HudState, 'phase' | 'splits' | 'lastLap' | 'bestLap'>): BeepKind[] {
    const out: BeepKind[] = [], ph = hud.phase, old = this.phase, red = salida?.[0] ?? 0, green = salida?.[1] ?? 0, on = ph === 'countdown' && !green ? red : 0, runs = ph === 'drive' || ph === 'finish';
    if (on > this.reds) out.push('count'); if (green && !this.green && (ph === 'drive' || ph === 'countdown')) out.push('go');
    if (ph === 'finish' && old === 'drive') out.push('finish'); else if (runs && hud.lastLap !== null && hud.lastLap !== this.last) out.push(this.best !== null && hud.bestLap !== null && hud.bestLap < this.best ? 'best' : 'lap'); else if (ph === 'drive' && hud.splits.length > this.splits) out.push('split');
    // en la pausa y en la repetición no cambia nada: al volver no puede sonar una vuelta vieja
    this.phase = ph; if (ph === 'pause' || ph === 'replay') return out; this.reds = on; this.green = green; this.splits = hud.splits.length; this.last = hud.lastLap; this.best = hud.bestLap; return out;
  }
}
