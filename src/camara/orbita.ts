import * as THREE from 'three/webgpu';
import type { ControlCamara } from './controlCamara';

/** Un punto del recorrido en coordenadas cilíndricas alrededor de la mujer. */
interface Plano { angulo: number; radio: number; alto: number; mira: number; focal: number; giro: number }

const suave = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (t * 6 - 15) + 10); };

/**
 * Órbita lenta alrededor de la mujer. Por delante va baja y lejos, como en el
 * contrapicado de la referencia; por los lados se acerca para caber en la boca
 * de la concavidad, y por detrás sube para mostrar la plaza.
 */
export class Orbita {
  activa = false;
  /** Segundos que tarda una vuelta. */
  vuelta = 150;

  private angulo = -0.45;
  private tiempo = 0;
  private mezcla = 1;
  private desde: Plano | null = null;
  private masa = 0.5;

  constructor(private control: ControlCamara) {}

  /** Empieza desde donde esté la cámara y entra en el recorrido en unos segundos. */
  encender(desdeAqui = true) {
    this.activa = true;
    this.mezcla = desdeAqui ? 0 : 1;
    const { camara: c, orbita: o, focal, giro } = this.control;
    this.desde = { angulo: Math.atan2(c.position.x, c.position.z), radio: Math.max(0.5, Math.hypot(c.position.x, c.position.z)), alto: c.position.y, mira: o.target.y, focal, giro };
    // Si venía de otro lado, la vuelta sigue desde el ángulo actual
    if (desdeAqui) this.angulo = this.desde.angulo;
  }

  apagar() { this.activa = false; this.control.aparte = 0; }
  /** Vuelve al ángulo de apertura. */
  reiniciar() { this.angulo = -0.45; this.tiempo = 0; this.encender(); this.angulo = -0.45; }

  /** `gesto` abre el plano: del rostro sereno a las alas completas. `nivel` es la fuerza de la música. */
  avanzar(dt: number, gesto: number, nivel: number, girando: boolean) {
    if (!this.activa) return;
    this.tiempo += dt;
    if (girando) this.angulo += dt * ((2 * Math.PI) / this.vuelta) * (1 - 0.28 * Math.cos(2 * this.angulo));
    this.masa += (nivel - this.masa) * (1 - Math.exp(-dt / 5));
    const p = this.plano(gesto);
    if (this.mezcla < 1 && this.desde) {
      this.mezcla = Math.min(1, this.mezcla + dt / 5);
      const k = suave(this.mezcla), d = this.desde, L = THREE.MathUtils.lerp;
      const giro = Math.atan2(Math.sin(p.angulo - d.angulo), Math.cos(p.angulo - d.angulo));
      p.angulo = d.angulo + giro * k;
      p.radio = Math.exp(L(Math.log(d.radio), Math.log(p.radio), k));
      p.alto = L(d.alto, p.alto, k);
      p.mira = L(d.mira, p.mira, k);
      p.focal = Math.exp(L(Math.log(d.focal), Math.log(p.focal), k));
      p.giro = L(d.giro, p.giro, k);
    }
    this.control.seguir(new THREE.Vector3(Math.sin(p.angulo) * p.radio, p.alto, Math.cos(p.angulo) * p.radio), new THREE.Vector3(0, p.mira, 0), p.focal, p.giro);
  }

  private plano(gesto: number): Plano {
    const t = this.tiempo;
    // En la portada la cámara casi no se mueve: solo respira
    const angulo = this.angulo + 0.035 * Math.sin(t * 0.21);
    const c = Math.cos(angulo);
    const abre = suave(gesto * 0.92 + 0.02);
    const lejos = 4.35 + (c > 0 ? 2.9 : 1.25) * c * c;
    // Acercamientos de casi un minuto, y algo más de aire cuando canta todo el coro
    const empuje = (1 - 0.13 * (0.5 - 0.5 * Math.cos(t / 9))) * (0.96 + 0.09 * this.masa);
    const radio = lejos * empuje * THREE.MathUtils.lerp(0.56, 1, abre);
    const alto = 1.5 - 1.05 * c + 0.18 * Math.sin(t * 0.077);
    const { ancho, alto: a } = this.control.marco;
    this.control.aparte = ancho > a ? 0.17 * (1 - abre) : 0;
    const vertical = Math.min(1.7, 1 + Math.max(0, 1.5 - ancho / a) * 0.62); // en pantallas altas se cierra el plano
    return {
      angulo, radio,
      alto: THREE.MathUtils.lerp(1.5 - 0.25 * c, alto, abre),
      mira: THREE.MathUtils.lerp(1.46, 1.5 - 0.22 * Math.max(0, -c), abre) + 0.12 * abre * Math.max(0, c),
      focal: 45 * (lejos / 7.25) ** 0.78 * vertical * THREE.MathUtils.lerp(1.12, 1, abre),
      giro: 1.1 * Math.sin(t * 0.053) * abre,
    };
  }
}
