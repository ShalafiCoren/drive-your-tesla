/** Lo que cambia de un mundo a otro. La ciudad del circuito es lo de siempre y no hace falta decirlo; otro mundo cambia aqui lo suyo ANTES de que se cargue nada mas: su pagina importa primero el fichero que lo hace y despues la aplicacion.
 *  Aqui no se importa nada pesado: este fichero lo lee `shared.ts` al nacer. */
import type { Gpu } from '../core/gpu';
import type { Loader } from '../core/loader';
import type { Textures } from '../core/textures';
import type { Settings } from '../types';
import type { Track } from '../world/track';
import type { Ambient } from './ambient';
import type { FrameInput } from './parts';
import ambiente from '../ciudad/wgsl/ambiente.wgsl?raw';
import sol from '../ciudad/wgsl/sol.wgsl?raw';

/** Una pieza de la imagen que se engancha sola al pintor: `new C(renderer, track)`, `await load(loader)`. grupo: las del mismo se cargan una detras de otra; `mundo` y `calle`, sin esperar a la luz; `coche`, despues de ella. */
export interface Pieza { name: string; title: string; load: () => Promise<any>; cls: string; weight: number; grupo: 'mundo' | 'calle' | 'coche'; /** en una web, llega cuando ya se conduce */ luego?: boolean }
export interface Mundo {
  /** el de la portada */ titulo: string; /** de quién son los datos del mapa, en pequeño */ mapa?: string;
  /** lo que cambia de los ajustes de fábrica */ ajustes: Partial<Settings>;
  /** true: se va por donde se quiere, sin vueltas ni reloj ni salida */ libre: boolean;
  /** los dos trozos de WGSL con la luz de alrededor y el sol: mismas funciones, otro cielo */ ambiente: string; sol: string;
  /** texturas y numeros de `ambiente` */ luz: ((gpu: Gpu, loader: Loader, textures: Textures) => Promise<Ambient>) | null;
  /** el suelo del coche; null = el circuito */ pista: ((loader: Loader) => Promise<Track>) | null;
  /** null = las de la ciudad */ piezas: Pieza[] | null; adelanto: string[];
  /** ultima mano a los numeros de cada imagen: sol, luces, revelado */ imagen: ((i: FrameInput) => void) | null;
  /** el suelo mojado refleja: se pinta la calle otra vez, del reves */ espejo: boolean;
  /** se ve a alguien al volante: casco, mono y guantes. false: el volante gira solo */ conductor: boolean;
  /** cuanta luz dejan pasar los cristales vistos desde fuera: 1 = los del modelo */ lunas: number;
}
export const MUNDO: Mundo = { titulo: 'Conduce tu Tesla', ajustes: {}, libre: false, ambiente, sol, luz: null, pista: null, piezas: null, adelanto: [], imagen: null, espejo: true, conductor: true, lunas: 1 };
