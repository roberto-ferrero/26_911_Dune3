/** Cuánto trabajo se le da al equipo. */
export interface Calidad {
  id: 'alta' | 'media' | 'baja';
  nombre: string;
  /** Tope de píxeles por punto de pantalla. */
  pixeles: number;
  /** Muestras del desenfoque de fondo. */
  muestras: number;
  /** Lado del mapa de sombras. */
  sombra: number;
  /** Personas en la plaza respecto al total. */
  densidad: number;
  /** Hilos de cada tela, a lo largo y a lo ancho, respecto al patrón. */
  hilos: number;
  /** Hebras de pelo respecto al total. */
  pelo: number;
}

export const CALIDADES: Calidad[] = [
  { id: 'alta', nombre: 'Alta', pixeles: 2, muestras: 22, sombra: 4096, densidad: 1, hilos: 1, pelo: 1 },
  { id: 'media', nombre: 'Media', pixeles: 1.25, muestras: 14, sombra: 2048, densidad: 0.6, hilos: 0.8, pelo: 0.65 },
  { id: 'baja', nombre: 'Baja', pixeles: 1, muestras: 8, sombra: 2048, densidad: 0.3, hilos: 0.6, pelo: 0.35 },
];

const CLAVE = 'dune3.calidad';

/** La de la dirección, la que se eligió la última vez o la que corresponde al dispositivo. */
export function elegirCalidad(pedida: string | null): Calidad {
  let guardada: string | null = null;
  try { guardada = localStorage.getItem(CLAVE); } catch { /* sin almacenamiento */ }
  const movil = matchMedia('(pointer: coarse)').matches;
  return CALIDADES.find((c) => c.id === (pedida ?? guardada)) ?? CALIDADES[movil ? 2 : 0];
}

export function recordarCalidad(id: string) {
  try { localStorage.setItem(CLAVE, id); } catch { /* sin almacenamiento */ }
}

/**
 * Vigila la fluidez y baja la resolución si el equipo no llega a 50 fotogramas por
 * segundo. No la vuelve a subir: ir y venir se nota más que un poco menos de nitidez.
 */
export class Ritmo {
  escala = 1;
  private tiempo = 0;
  private cuenta = 0;
  private espera = 4; // los primeros segundos compilan sombreadores

  /** Devuelve true cuando hay que aplicar una escala nueva. */
  medir(dt: number): boolean {
    // Sin foco o en segundo plano el navegador frena la página, y no es culpa del equipo
    if (!document.hasFocus() || document.hidden || dt > 0.5) { this.tiempo = this.cuenta = 0; return false; }
    if (this.espera > 0) { this.espera -= dt; return false; }
    this.tiempo += dt;
    this.cuenta++;
    if (this.tiempo < 2.5) return false;
    const fps = this.cuenta / this.tiempo;
    this.tiempo = this.cuenta = 0;
    if (fps > 50 || this.escala <= 0.55) return false;
    this.escala = Math.max(0.55, this.escala * (fps < 35 ? 0.75 : 0.87));
    this.espera = 1.5;
    return true;
  }
}
