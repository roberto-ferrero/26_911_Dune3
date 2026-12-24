import * as THREE from 'three/webgpu';
import { Fn, exp, length, max, mx_noise_vec3, pow, smoothstep, uniform, uniformArray, vec3 } from 'three/tsl';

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

/** Viento local: sopla en una dirección alrededor de un punto. */
export interface Foco {
  x: number;
  y: number;
  z: number;
  direccion: number;
  inclinacion: number;
  fuerza: number; // m/s en el centro
  radio: number; // distancia a la que queda un 37 % de la fuerza
  caida: number; // 1 = se apaga poco a poco; 8 = borde marcado
  rafagas: number;
}

export interface AjustesRaton {
  influencia: number; // 0 = no hace nada; 1 = manda sobre el resto del viento
  fuerza: number; // m/s
}

export const VIENTO_INICIAL: AjustesViento = {
  direccion: 115, inclinacion: 12, fuerza: 0.8, ascendente: 4.2, apertura: 1.3, turbulencia: 0.7, rafagas: 0.35,
};
export const FOCO_INICIAL: Foco = { x: -1.3, y: 1.1, z: 0.4, direccion: 90, inclinacion: 20, fuerza: 6, radio: 1.2, caida: 2, rafagas: 0.35 };
export const RATON_INICIAL: AjustesRaton = { influencia: 0.8, fuerza: 8 };

export const MAX_FOCOS = 8;

/** Vector unitario de una dirección y una inclinación en grados. */
export function vectorDe(d: { direccion: number; inclinacion: number }, destino = new THREE.Vector3()) {
  const a = THREE.MathUtils.degToRad(d.direccion);
  const e = THREE.MathUtils.degToRad(d.inclinacion);
  return destino.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
}

// Ráfagas: ondas lentas sin periodo común, así no se nota la repetición
const onda = (t: number) => 0.5 * Math.sin(t * 0.83) + 0.3 * Math.sin(t * 1.97 + 1.3) + 0.2 * Math.sin(t * 4.1 + 0.4);

/**
 * Suma de vientos en cada punto: general, corriente ascendente que se abre
 * desde la mujer, focos locales, soplo del ratón y turbulencia que viaja con el aire.
 */
export class Viento {
  readonly ajustes: AjustesViento = { ...VIENTO_INICIAL };
  readonly raton: AjustesRaton = { ...RATON_INICIAL };
  readonly focos: Foco[] = [];

  /** Soplo aproximado a la altura de la melena, para mecer las puntas. */
  readonly sobreElPelo = new THREE.Vector3();

  private general = new THREE.Vector3();
  private uGeneral = uniform(this.general);
  private uAscendente = uniform(0);
  private uApertura = uniform(0);
  private uTurbulencia = uniform(0);
  private uArrastre = uniform(new THREE.Vector3());
  private focoLugar = Array.from({ length: MAX_FOCOS }, () => new THREE.Vector4(0, 0, 0, 1)); // xyz, radio
  private focoSoplo = Array.from({ length: MAX_FOCOS }, () => new THREE.Vector4(0, 0, 0, 2)); // velocidad, caída
  private uFocoLugar = uniformArray(this.focoLugar, 'vec4');
  private uFocoSoplo = uniformArray(this.focoSoplo, 'vec4');
  private uRaton = uniform(new THREE.Vector3());
  private uSoploRaton = uniform(0);
  private uCede = uniform(0);
  private tiempo = 0;

  /** `presencia` va de 0 a 1 y sube o baja despacio; `impulso` añade fuerza a los gestos rápidos. */
  soplarRaton(punto: THREE.Vector3, presencia: number, impulso: number) {
    const { influencia, fuerza } = this.raton;
    this.uRaton.value.copy(punto);
    this.uSoploRaton.value = fuerza * influencia * presencia * (1 + impulso);
    this.uCede.value = 0.75 * influencia * presencia; // la forma de alas nunca se apaga del todo
  }

  avanzar(dt: number) {
    const s = this.ajustes;
    this.tiempo += dt;
    const t = this.tiempo;
    vectorDe(s, this.general).multiplyScalar(s.fuerza * Math.max(0, 1 + s.rafagas * onda(t)));
    this.uAscendente.value = s.ascendente * (1 + s.rafagas * 0.5 * Math.sin(t * 1.31 + 2));
    this.uApertura.value = s.apertura;
    this.uTurbulencia.value = s.turbulencia;
    // La turbulencia viaja con el viento. Se acumula para que un cambio de dirección no la haga saltar.
    const arrastre = this.uArrastre.value;
    arrastre.addScaledVector(this.general, dt);
    arrastre.y += (s.ascendente * 0.8 + 0.15) * dt;

    this.sobreElPelo.copy(this.general).multiplyScalar(0.25);
    this.sobreElPelo.y += this.uAscendente.value * 0.12;

    const v = new THREE.Vector3();
    for (let k = 0; k < MAX_FOCOS; k++) {
      const f = this.focos[k];
      if (!f) { this.focoSoplo[k].set(0, 0, 0, 2); continue; }
      vectorDe(f, v).multiplyScalar(f.fuerza * Math.max(0, 1 + f.rafagas * onda(t + 7.3 * (k + 1))));
      this.focoLugar[k].set(f.x, f.y, f.z, f.radio);
      this.focoSoplo[k].set(v.x, v.y, v.z, f.caida);
    }
  }

  /** Nodo TSL con la velocidad del viento en `p`. */
  readonly en = Fn(([p]: [THREE.Node<'vec3'>]) => {
    const radio = vec3(p.x, 0, p.z);
    const fuera = radio.div(max(length(radio), 0.15));
    const cerca = exp(length(radio).mul(-0.35)); // la corriente pierde fuerza al alejarse
    const altura = smoothstep(0.75, 1.55, p.y).mul(0.95).add(0.05); // junto al suelo apenas se nota
    const sube = vec3(0, 1, 0).add(fuera.mul(this.uApertura)).mul(this.uAscendente).mul(cerca).mul(altura);
    const total = this.uGeneral.add(sube).toVar();
    const rapidez = length(this.uGeneral).add(this.uAscendente).toVar(); // de la que sale la turbulencia
    for (let k = 0; k < MAX_FOCOS; k++) {
      const lugar = this.uFocoLugar.element(k) as unknown as THREE.Node<'vec4'>;
      const soplo = this.uFocoSoplo.element(k) as unknown as THREE.Node<'vec4'>;
      const d = max(length(p.sub(lugar.xyz)).div(lugar.w), 1e-3);
      const local = soplo.xyz.mul(exp(pow(d, soplo.w).negate())).toVar();
      total.addAssign(local);
      rapidez.addAssign(length(local).mul(0.5));
    }
    // El ratón sopla desde su punto hacia fuera, en todas direcciones
    const desde = p.sub(this.uRaton);
    const l = length(desde);
    const chorro = this.uSoploRaton.div(l.div(2.2).pow(2).add(1)).toVar();
    const cede = this.uCede.oneMinus();
    total.assign(total.mul(cede).add(desde.div(max(l, 0.15)).mul(chorro)));
    rapidez.assign(rapidez.mul(cede).add(chorro.mul(0.35)));

    const q = p.sub(this.uArrastre);
    const ruido = mx_noise_vec3(q.mul(1.1)).add(mx_noise_vec3(q.mul(2.7).add(17)).mul(0.5));
    return total.add(ruido.mul(rapidez).mul(this.uTurbulencia));
  });
}
