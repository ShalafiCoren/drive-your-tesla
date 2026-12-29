/**
 * La foto de tu coche para la próxima carga: mientras el juego arranca se ve tu Model 3, con el wrap que llevaba la última vez, y al terminar esa foto se convierte en la portada en vivo.
 * La primera vez, o si el navegador no deja guardar nada, se ve la que viene con el juego (carga.webp).
 */
import deCasa from './carga.webp';

const SITIO = 'conduce.foto', ANCHO = 1600;

/** La que ya puso index.html, para que no se vea ni un parpadeo; si no está, una nueva. */
export function fotoDeCarga(): HTMLImageElement {
  const ya = document.getElementById('foto'); if (ya instanceof HTMLImageElement) { ya.removeAttribute('id'); return ya; }
  const im = new Image(); im.alt = ''; try { im.src = localStorage.getItem(SITIO) || deCasa; } catch { im.src = deCasa; } return im;
}

/** Se llama antes de dibujar la imagen. La foto se hace justo al acabar de dibujarla, porque después el navegador ya se ha llevado el lienzo de WebGPU. */
export function hazFoto(lienzo: HTMLCanvasElement) {
  queueMicrotask(async () => {
    try {
      const im = await createImageBitmap(lienzo, { resizeWidth: ANCHO, resizeHeight: Math.round(ANCHO * lienzo.height / lienzo.width), resizeQuality: 'medium' }), c = new OffscreenCanvas(im.width, im.height), q = c.getContext('2d', { willReadFrequently: true })!; q.drawImage(im, 0, 0); im.close();
      const d = q.getImageData(0, c.height >> 1, c.width, 1).data; let luz = 0; for (let i = 0; i < d.length; i += 4) luz += d[i] + d[i + 1] + d[i + 2]; if (luz < c.width * 12) return;      // un lienzo negro no es una foto: se queda la de antes
      const r = new FileReader(); r.onload = () => { try { localStorage.setItem(SITIO, r.result as string); } catch { /* no cabe o no deja: la de casa */ } }; r.readAsDataURL(await c.convertToBlob({ type: 'image/webp', quality: .8 }));
    } catch { /* sin foto nueva no pasa nada */ }
  });
}
