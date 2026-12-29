/** Lo que pone la página cuando el juego no lo da su propio servidor (herramientas/llevar.py): va entero dentro de un fichero, o en una web, con cada dato por su lado. En casa no existe. */
export interface Dato { /** cuántos bytes son */ b: number; /** en qué ficheros están, por orden */ t: string[]; /** 1 = puede llegar después de salir a conducir */ d?: 1 }
export interface Dentro {
  /** dirección de verdad de un wrap, una miniatura… */ url(u: string): string; /** la del hilo de sonido */ hilo(k: string): string; /** lo que se ha pedido y no está */ faltan: string[];
  /** solo en una web. parte = lo que mide cada trozo menos el último; red = el fetch() del navegador, que el de la página ya no es el suyo */
  web?: { datos: Record<string, Dato>; parte: number; red: typeof fetch; /** lo pone quien baja los datos: así todo pasa por la misma cuenta */ bytes?: (camino: string) => Promise<Uint8Array>; /** la página de entrada se quita */ entra?: () => void; /** en la web hay dos mundos: en cuál se está, y lo que pone el botón para ir al otro */ mundo?: string; otro?: string; /** se abre la página otra vez en el otro, con el mismo coche */ cambia?: () => void };
}
export const DENTRO = (globalThis as { DENTRO?: Dentro }).DENTRO;
/** El otro mundo, si lo hay: lo que pone el botón («Ir a la carrera») y cómo se pasa a él. En la web lo dice la página de entrada; aquí, la que ha abierto el juego con <meta name="otro" content="Ir a la carrera|../carrera/">. */
export const OTRO: { nombre: string; cambia(): void } | null = (() => {
  const w = DENTRO?.web; if (w) return w.otro && w.cambia ? { nombre: w.otro, cambia: w.cambia } : null;
  const [nombre, donde] = (typeof document === 'undefined' ? '' : document.querySelector<HTMLMetaElement>('meta[name=otro]')?.content ?? '').split('|'); return donde ? { nombre, cambia: () => location.assign(donde) } : null;
})();
/** ¿Está probado el paseo en las gráficas integradas de un ordenador? Mientras no, ahí la web solo deja la carrera: parar una pantalla ajena es peor que no jugar. */
export const PASEO_EN_INTEGRADAS = false;
/** Los dedos mandan: un móvil o una tableta. */
export const TACTIL = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
