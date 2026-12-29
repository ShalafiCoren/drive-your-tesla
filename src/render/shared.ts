/** Texto WGSL con el que empieza todo sombreador del mundo: numeros del fotograma, luz suave, cielo y bruma, materiales. Las tres piezas del bosque (ends, ambient, sun) son aqui las de la ciudad. */
import frame from './wgsl/frame.wgsl?raw';
import { MUNDO } from './mundo';
import brdf from './wgsl/brdf.wgsl?raw';
import surface from './wgsl/surface.wgsl?raw';
import luz from '../ciudad/wgsl/luz_comun.wgsl?raw';
import around from './wgsl/around.wgsl?raw';
import beside from './wgsl/outside_light.wgsl?raw';
import camino from './wgsl/camino.wgsl?raw';

export const SHARED = [frame, MUNDO.ambiente, brdf, surface, MUNDO.sol, luz, beside].join('\n');
/** Para el suelo y todo lo que refleja: usa el grupo 1. */
export const SHARED_GROUND = SHARED + '\n' + around;
/** Va detrás del sombreador de quien se mueva por su cuenta y tenga camino() (WorldPart). */
export const CAMINO = '\n' + camino;
