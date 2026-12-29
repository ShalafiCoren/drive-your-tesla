/** Entrada del barrio. Lo primero, cambiar el mundo; despues, el juego de siempre. */
import './pon';
import { App } from '../app/app';
import { readParams } from '../app/params';

new App(document.getElementById('view') as HTMLCanvasElement, readParams()).start();
