import type { Orbita } from '../camara/orbita';
import type { Pose } from '../escena/pose';
import type { Musica } from '../musica/musica';
import type { Viento } from '../tela/viento';
import type { OpcionesFuncion } from './opciones';

export type Modo = 'portada' | 'funcion' | 'editor';

/** La tela tarda en responder: el viento se adelanta un poco a lo que se oye. */
const ADELANTO = 0.12;

/** Pone de acuerdo la música, el gesto, el viento y la cámara. */
export class Funcion {
  modo: Modo = 'portada';
  /** En el editor, sin música, la pose se elige a mano. */
  brazosEnAlto = true;
  /** Una pausa detiene también la cámara y la tela. */
  pausada = false;

  constructor(private musica: Musica, private pose: Pose, private viento: Viento | null, private orbita: Orbita, readonly opciones: OpcionesFuncion) {}

  private objetivo() {
    const { espectro, tiempo, acabada, suena } = this.musica;
    if (this.modo === 'editor' && !suena) return this.brazosEnAlto ? 1 : 0;
    if (this.modo === 'portada' || !espectro || acabada) return 0;
    const d = this.opciones.gesto;
    const sube = (tiempo - espectro.inicio) / d, baja = (espectro.fin - tiempo) / (d * 0.7);
    return Math.min(1, Math.max(0, Math.min(sube, baja)));
  }

  avanzar(dt: number) {
    const { pose, viento, musica, opciones } = this;
    const presencia = musica.avanzar(dt);
    if (this.pausada) return;
    if (viento) {
      // Con un tope de rapidez, saltar a otro punto de la pieza no da un tirón a los brazos
      const falta = this.objetivo() - pose.gesto, tope = (dt / opciones.gesto) * 1.5;
      pose.gesto += Math.min(tope, Math.max(-tope, falta));
      const a = Math.min(1, Math.max(0, (pose.gesto - 0.32) / 0.68));
      viento.animo = a * a * (3 - 2 * a);
      const e = musica.espectro, t = musica.tiempo + ADELANTO;
      viento.escuchar(e ? opciones.influencia * presencia : 0, (b, hace) => e!.leer(b, t - hace));
    }
    const nivel = musica.espectro && musica.suena ? musica.espectro.nivel(musica.tiempo) : 0.5;
    this.orbita.vuelta = opciones.vuelta;
    this.orbita.avanzar(dt, viento ? pose.gesto : 1, nivel, this.modo !== 'portada');
  }
}
