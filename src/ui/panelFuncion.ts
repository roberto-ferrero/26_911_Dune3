import type { Orbita } from '../camara/orbita';
import type { Funcion } from '../experiencia/funcion';
import { RANGOS_FUNCION, guardarOpciones, type OpcionesFuncion } from '../experiencia/opciones';
import type { Musica } from '../musica/musica';
import { pedirArchivo } from './archivos';

export const PLANTILLA_FUNCION = `
  <details open class="funcion">
    <summary>Función</summary>
    <p class="fila">
      <button type="button" data-f="ver">Ver la función</button>
      <button type="button" data-f="tocar">Tocar aquí</button>
    </p>
    <p class="nota pieza-panel"></p>
    <canvas class="espectro" width="248" height="48" aria-label="Espectro de la pieza"></canvas>
    <p class="fila">
      <button type="button" data-f="elegir">Elegir la música</button>
      <button type="button" data-f="olvidar" hidden>Quitarla</button>
    </p>
    <div class="mandos mandos-funcion"></div>
    <label class="si"><input type="checkbox" data-f-si="brazos" checked> Brazos en alto sin música</label>
    <label class="si"><input type="checkbox" data-f-si="orbita"> Cámara en órbita</label>
  </details>`;

const coma = (n: number, d = 0) => n.toFixed(d).replace('.', ',');
const MANDOS: [string, keyof OpcionesFuncion, number, (n: number) => string][] = [
  ['Música en el viento', 'influencia', 0.01, (n) => `${coma(n * 100)} %`],
  ['Volumen', 'volumen', 0.01, (n) => `${coma(n * 100)} %`],
  ['Duración del gesto', 'gesto', 1, (n) => `${coma(n)} s`],
  ['Vuelta de la cámara', 'vuelta', 5, (n) => `${coma(n)} s`],
];

export function crearPanelFuncion(raiz: HTMLElement, funcion: Funcion, musica: Musica, orbita: Orbita, ver: () => void) {
  const $ = <T extends HTMLElement>(s: string) => raiz.querySelector<T>(s)!;
  const { opciones } = funcion;
  for (const [texto, clave, paso, unidad] of MANDOS) {
    const l = document.createElement('label'), v = document.createElement('output'), r = document.createElement('input');
    const [min, max] = RANGOS_FUNCION[clave];
    Object.assign(r, { type: 'range', min: String(min), max: String(max), step: String(paso), value: String(opciones[clave]) });
    r.value = String(opciones[clave]);
    v.textContent = unidad(opciones[clave]);
    l.append(texto, v, r);
    r.addEventListener('input', () => {
      opciones[clave] = Number(r.value);
      v.textContent = unidad(opciones[clave]);
      if (clave === 'volumen') musica.volumen = opciones.volumen;
      guardarOpciones(opciones);
    });
    $('.mandos-funcion').append(l);
  }
  const acciones: Record<string, () => void> = {
    ver,
    tocar() { if (musica.suena) musica.parar(); else void musica.tocar(); },
    elegir: () => pedirArchivo('audio/*', (f) => void musica.elegir(f)),
    olvidar: () => void musica.olvidar(),
  };
  raiz.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).dataset.f;
    if (a) acciones[a]?.();
  });
  raiz.addEventListener('change', (e) => {
    const c = e.target as HTMLInputElement;
    if (c.dataset.fSi === 'brazos') funcion.brazosEnAlto = c.checked;
    if (c.dataset.fSi === 'orbita') { if (c.checked) orbita.encender(); else orbita.apagar(); }
  });
  const lienzo = $<HTMLCanvasElement>('.espectro');
  let fondo: ImageData | null = null;
  lienzo.addEventListener('click', (e) => { if (musica.espectro) musica.tiempo = (e.offsetX / lienzo.clientWidth) * musica.espectro.duracion; });

  return {
    pintar() {
      $('.pieza-panel').textContent = musica.error || (musica.cargando || !musica.lista ? 'Preparando la música…' : musica.nombre);
      $('[data-f="olvidar"]').hidden = musica.provisional;
      $('[data-f="tocar"]').textContent = musica.suena ? 'Parar' : 'Tocar aquí';
      if (musica.espectro) {
        musica.espectro.dibujar(lienzo);
        fondo = lienzo.getContext('2d')!.getImageData(0, 0, lienzo.width, lienzo.height);
      }
    },
    refrescar() {
      $<HTMLInputElement>('[data-f-si="orbita"]').checked = orbita.activa;
      if (!fondo || !musica.espectro) return;
      const g = lienzo.getContext('2d')!;
      g.putImageData(fondo, 0, 0);
      g.fillStyle = '#fff';
      g.fillRect((musica.tiempo / musica.espectro.duracion) * lienzo.width, 0, 1.5, lienzo.height);
    },
  };
}
