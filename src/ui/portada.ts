import type { Funcion } from '../experiencia/funcion';
import type { Musica } from '../musica/musica';
import { pedirArchivo } from './archivos';

const reloj = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Avance de la carga sobre la portada que ya trae index.html. */
export function anunciar(texto: string, parte: number) {
  const p = document.querySelector<HTMLElement>('.portada')!;
  p.querySelector('.carga')!.textContent = texto;
  p.querySelector<HTMLElement>('.avance i')!.style.width = `${Math.round(parte * 100)}%`;
}

interface Opciones {
  musica: Musica;
  funcion: Funcion;
  /** `false` si no hay WebGPU: entonces no hay gesto ni viento. */
  completa: boolean;
  empezar(): void;
  pausar(): void;
  editor(): void;
}

export function crearPortada(o: Opciones) {
  const raiz = document.querySelector<HTMLElement>('.portada')!;
  const $ = <T extends HTMLElement>(s: string, en: HTMLElement = raiz) => en.querySelector<T>(s)!;
  const { musica, funcion } = o;
  const empezar = $<HTMLButtonElement>('.empezar');
  const barra = document.createElement('div');
  barra.className = 'barra';
  barra.innerHTML = `
    <button type="button" class="pausa">Pausa</button>
    <span class="momento"></span>
    <button type="button" class="linea" aria-label="Ir a un momento de la pieza"><canvas width="600" height="28"></canvas><i></i></button>
    <button type="button" class="abrir">Editor</button>`;
  document.body.append(barra);

  empezar.addEventListener('click', () => o.empezar());
  $('.elegir').addEventListener('click', () => pedirArchivo('audio/*', (f) => void musica.elegir(f)));
  $('.a-editor').addEventListener('click', () => o.editor());
  $('.pausa', barra).addEventListener('click', () => o.pausar());
  $('.abrir', barra).addEventListener('click', () => o.editor());
  $('.linea', barra).addEventListener('click', (e) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (musica.espectro) musica.tiempo = Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width)) * musica.espectro.duracion;
  });

  // Un archivo de audio soltado en cualquier parte sustituye a la música
  addEventListener('dragover', (e) => e.preventDefault());
  addEventListener('drop', (e) => {
    e.preventDefault();
    const f = e.dataTransfer?.files[0];
    if (f && (f.type.startsWith('audio/') || /\.(mp3|m4a|aac|ogg|opus|flac|wav)$/i.test(f.name))) void musica.elegir(f);
  });

  // Durante la función el cursor sopla: los mandos solo salen al acercarse al borde de abajo
  let hasta = 0;
  addEventListener('pointermove', (e) => { if (e.clientY > innerHeight - 110) hasta = performance.now() + 1600; });
  addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') hasta = performance.now() + 2600; });

  function pintar() {
    const pieza = $('.pieza');
    pieza.textContent = musica.error || (musica.cargando ? 'Escuchando la pieza…'
      : !musica.lista ? 'Afinando el coro…'
        : musica.provisional ? 'Suena un coro provisional. Elige tu grabación de Spem in alium.' : musica.nombre);
    $('.elegir').textContent = musica.provisional ? 'Elegir la música' : 'Cambiar la música';
    empezar.disabled = !musica.lista || musica.cargando;
    empezar.textContent = musica.acabada ? 'Repetir' : 'Comenzar';
    if (musica.espectro) musica.espectro.dibujar($<HTMLCanvasElement>('canvas', barra));
  }
  pintar();

  return {
    pintar,
    lista() {
      raiz.classList.add('lista');
      if (!o.completa) $('.aviso').textContent = 'Este navegador no ofrece WebGPU: verás la escena quieta. Con Chrome o Edge al día, las telas vuelan.';
      pintar();
    },
    refrescar() {
      const enFuncion = funcion.modo === 'funcion';
      document.body.dataset.modo = funcion.modo;
      const visible = enFuncion && (funcion.pausada || performance.now() < hasta);
      barra.classList.toggle('visible', visible);
      document.body.classList.toggle('sin-cursor', enFuncion && !visible);
      if (!visible || !musica.espectro) return;
      $('.pausa', barra).textContent = funcion.pausada ? 'Seguir' : 'Pausa';
      $('.momento', barra).textContent = `${reloj(musica.tiempo)} / ${reloj(musica.espectro.duracion)}`;
      $('.linea i', barra).style.left = `${(musica.tiempo / musica.espectro.duracion) * 100}%`;
    },
  };
}
