/** Las tuberías de la tarjeta: un sombreador ya compilado con su forma de dibujar. Compilar tarda, y las que se piden al ir a dibujar (createRenderPipeline) paran la imagen hasta que acaban, una detrás de otra: con la tarjeta ocupada, tres segundos.
 *  Aquí la receta de cada una se escribe una vez y hay dos caminos. `pide` la encarga aparte, a la vez que las demás, mientras llegan los ficheros. `da` la entrega; si todavía no está hecha, o el encargo falló, la hace en el momento, como siempre, y la queja de la tarjeta sale donde se espera. */
export type Receta = GPURenderPipelineDescriptor | GPUComputePipelineDescriptor;

export class Tubos<P extends GPURenderPipeline | GPUComputePipeline = GPURenderPipeline> {
  private hechas = new Map<string, P>(); private pedidas = new Map<string, Promise<void>>();
  constructor(private d: GPUDevice) {}
  /** La tubería, ya. */
  da(nombre: string, receta: () => Receta): P {
    let p = this.hechas.get(nombre); if (p) return p; const r = receta(); p = ('compute' in r ? this.d.createComputePipeline(r) : this.d.createRenderPipeline(r)) as P; this.hechas.set(nombre, p); return p;
  }
  /** La encarga y no para a nadie. Pedirla dos veces es pedirla una. No se queja: si falla, la hará `da`. */
  pide(nombre: string, receta: () => Receta): Promise<void> {
    let q = this.pedidas.get(nombre); if (q || this.hechas.has(nombre)) return q ?? Promise.resolve(); const r = receta(), p: Promise<GPURenderPipeline | GPUComputePipeline> = 'compute' in r ? this.d.createComputePipelineAsync(r) : this.d.createRenderPipelineAsync(r);
    q = p.then(p => { if (!this.hechas.has(nombre)) this.hechas.set(nombre, p as P); }, () => {}); this.pedidas.set(nombre, q); return q;
  }
}
