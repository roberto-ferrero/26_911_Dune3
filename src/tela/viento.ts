import * as THREE from 'three/webgpu';
import { Fn, exp, length, max, mx_noise_vec3, smoothstep, uniform, vec3 } from 'three/tsl';

export interface AjustesViento {
  /** Hacia dónde sopla, visto desde arriba: 0 = hacia la plaza, 90 = hacia la izquierda de la mujer. */
  direccion: number;
  inclinacion: number;
  fuerza: number; // m/s
  ascendente: number; // m/s
  apertura: number; // cuánto se abre hacia fuera la corriente ascendente
  turbulencia: number; // fracción de la velocidad
  rafagas: number; // fracción de la velocidad
}

export const VIENTO_INICIAL: AjustesViento = {
  direccion: 115, inclinacion: 12, fuerza: 0.8, ascendente: 4.2, apertura: 1.3, turbulencia: 0.7, rafagas: 0.35,
};

/**
 * Suma de vientos en cada punto: general, corriente ascendente que se abre
 * desde la mujer y turbulencia arrastrada por el propio viento.
 */
export class Viento {
  ajustes: AjustesViento = { ...VIENTO_INICIAL };
  /** Velocidad general con la ráfaga del momento, para dibujar la flecha. */
  readonly general = new THREE.Vector3();

  private uGeneral = uniform(new THREE.Vector3());
  private uAscendente = uniform(0);
  private uApertura = uniform(0);
  private uTurbulencia = uniform(0);
  private uArrastre = uniform(new THREE.Vector3());
  private tiempo = 0;

  direccion(destino = new THREE.Vector3()) {
    const a = THREE.MathUtils.degToRad(this.ajustes.direccion);
    const e = THREE.MathUtils.degToRad(this.ajustes.inclinacion);
    return destino.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
  }

  avanzar(dt: number) {
    const s = this.ajustes;
    this.tiempo += dt;
    const t = this.tiempo;
    // Ráfagas: ondas lentas sin periodo común, así no se nota la repetición
    const onda = 0.5 * Math.sin(t * 0.83) + 0.3 * Math.sin(t * 1.97 + 1.3) + 0.2 * Math.sin(t * 4.1 + 0.4);
    const r = Math.max(0, 1 + s.rafagas * onda);
    this.direccion(this.general).multiplyScalar(s.fuerza * r);
    this.uGeneral.value.copy(this.general);
    this.uAscendente.value = s.ascendente * (1 + s.rafagas * 0.5 * Math.sin(t * 1.31 + 2));
    this.uApertura.value = s.apertura;
    this.uTurbulencia.value = s.turbulencia * (this.general.length() + s.ascendente);
    // La turbulencia viaja con el viento. Se acumula para que un cambio de dirección no la haga saltar.
    const arrastre = this.uArrastre.value;
    arrastre.addScaledVector(this.general, dt);
    arrastre.y += (s.ascendente * 0.8 + 0.15) * dt;
  }

  /** Nodo TSL con la velocidad del viento en `p`. */
  readonly en = Fn(([p]: [THREE.Node<'vec3'>]) => {
    const radio = vec3(p.x, 0, p.z);
    const fuera = radio.div(max(length(radio), 0.15));
    const cerca = exp(length(radio).mul(-0.35)); // la corriente pierde fuerza al alejarse
    const altura = smoothstep(0.75, 1.55, p.y).mul(0.95).add(0.05); // junto al suelo apenas se nota
    const sube = vec3(0, 1, 0).add(fuera.mul(this.uApertura)).mul(this.uAscendente).mul(cerca).mul(altura);
    const q = p.sub(this.uArrastre);
    const ruido = mx_noise_vec3(q.mul(1.1)).add(mx_noise_vec3(q.mul(2.7).add(17)).mul(0.5));
    return this.uGeneral.add(sube).add(ruido.mul(this.uTurbulencia));
  });
}
