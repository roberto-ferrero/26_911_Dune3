import * as THREE from 'three/webgpu';
import { Fn, clamp, exp, float, floor, fract, int, length, max, mix, mx_noise_vec3, pow, smoothstep, uniform, uniformArray, vec3 } from 'three/tsl';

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

/** Bandas en que se reparte la música, y cuántos instantes pasados se recuerdan. */
export const BANDAS = 8;
export const INSTANTES = 40;
/** Tiempo entre instantes, en segundos. */
export const COMPAS = 0.05;
/** Rapidez a la que un golpe de voz recorre la tela desde la costura, en m/s. */
const RECORRIDO = 1.6;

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
  // Espectro reciente: por instante, dos vec4 con las ocho bandas. La tela lo lleva escrito a lo largo.
  private espectro = Array.from({ length: INSTANTES * 2 }, () => new THREE.Vector4(0.5, 0.5, 0.5, 0.5));
  private uEspectro = uniformArray(this.espectro, 'vec4');
  private uMusica = uniform(0);
  private uBrillo = uniform(0.5);
  /** Cuánto se ha despertado el aire: casi nada en reposo, 1 con los brazos alzados. */
  animo = 1;
  /** Fuerza media de la música, de 0 a 1. */
  private pulso = 0.5;
  private peso = 0;
  private tiempo = 0;

  /** `presencia` va de 0 a 1 y sube o baja despacio; `impulso` añade fuerza a los gestos rápidos. */
  soplarRaton(punto: THREE.Vector3, presencia: number, impulso: number) {
    const { influencia, fuerza } = this.raton;
    this.uRaton.value.copy(punto);
    this.uSoploRaton.value = fuerza * influencia * presencia * (1 + impulso);
    this.uCede.value = 0.75 * influencia * presencia; // la forma de alas nunca se apaga del todo
  }

  /**
   * La música manda en una parte del viento, `peso`, y el resto sigue como en los ajustes.
   * `leer(banda, hace)` da la fuerza de una banda hace tantos segundos.
   */
  escuchar(peso: number, leer: (banda: number, hace: number) => number) {
    this.peso = peso;
    this.uMusica.value = peso;
    let suma = 0;
    for (let k = 0; k < INSTANTES; k++) {
      for (let b = 0; b < BANDAS; b++) this.espectro[k * 2 + (b >> 2)].setComponent(b & 3, peso > 0 ? leer(b, k * COMPAS) : 0.5);
    }
    if (peso === 0) return;
    for (let b = 0; b < BANDAS; b++) suma += leer(b, 0);
    this.pulso = suma / BANDAS;
    this.uBrillo.value = (leer(5, 0) + leer(6, 0) + leer(7, 0)) / 3;
  }

  avanzar(dt: number) {
    const s = this.ajustes;
    this.tiempo += dt;
    const t = this.tiempo;
    // En parte el conjunto respira con la música; el reparto por telas se hace en `en`
    const vuelo = (0.1 + 0.9 * this.animo) * (1 + this.peso * 0.5 * (this.pulso - 0.5));
    vectorDe(s, this.general).multiplyScalar(vuelo * s.fuerza * Math.max(0, 1 + s.rafagas * onda(t)));
    this.uAscendente.value = vuelo * s.ascendente * (1 + s.rafagas * 0.5 * Math.sin(t * 1.31 + 2));
    this.uApertura.value = s.apertura;
    this.uTurbulencia.value = s.turbulencia;
    // La turbulencia viaja con el viento. Se acumula para que un cambio de dirección no la haga saltar.
    const arrastre = this.uArrastre.value;
    arrastre.addScaledVector(this.general, dt);
    arrastre.y += (this.uAscendente.value * 0.8 + 0.15) * dt;

    this.sobreElPelo.copy(this.general).multiplyScalar(0.25);
    this.sobreElPelo.y += this.uAscendente.value * 0.12;

    const v = new THREE.Vector3();
    for (let k = 0; k < MAX_FOCOS; k++) {
      const f = this.focos[k];
      if (!f) { this.focoSoplo[k].set(0, 0, 0, 2); continue; }
      vectorDe(f, v).multiplyScalar(vuelo * f.fuerza * Math.max(0, 1 + f.rafagas * onda(t + 7.3 * (k + 1))));
      this.focoLugar[k].set(f.x, f.y, f.z, f.radio);
      this.focoSoplo[k].set(v.x, v.y, v.z, f.caida);
    }
  }

  /** Fuerza de una banda, de 0 a 1, tal como sonaba cuando salió de la costura. */
  private enBanda = Fn(([banda, avance]: [THREE.Node<'float'>, THREE.Node<'float'>]) => {
    const leer = (k: THREE.Node<'int'>, b: THREE.Node<'int'>) => (this.uEspectro.element(k.mul(2).add(b.div(4))) as unknown as { element(i: THREE.Node): THREE.Node<'float'> }).element(b.mod(4));
    const t = clamp(avance.div(RECORRIDO * COMPAS), 0, INSTANTES - 1.001).toVar();
    const k0 = int(floor(t)).toVar(), b0 = int(floor(banda)).toVar();
    const b1 = b0.lessThan(BANDAS - 1).select(b0.add(1), b0).toVar();
    const enInstante = (k: THREE.Node<'int'>) => mix(leer(k, b0), leer(k, b1), fract(banda));
    return mix(enInstante(k0), enInstante(k0.add(1)), fract(t));
  });

  /** Nodo TSL con la velocidad del viento en `p`, para una tela movida por `banda` y a `avance` metros de su costura. */
  readonly en = Fn(([p, banda, avance]: [THREE.Node<'vec3'>, THREE.Node<'float'>, THREE.Node<'float'>]) => {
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
    // Cada tela recibe la fuerza de su banda, y la ola baja de la costura a la punta
    const golpe = mix(float(1), this.enBanda(banda, avance).mul(1.7).add(0.25), this.uMusica).toVar();
    total.mulAssign(golpe);
    rapidez.mulAssign(golpe);
    // El ratón sopla desde su punto hacia fuera, en todas direcciones
    const desde = p.sub(this.uRaton);
    const l = length(desde);
    const chorro = this.uSoploRaton.div(l.div(2.2).pow(2).add(1)).toVar();
    const cede = this.uCede.oneMinus();
    total.assign(total.mul(cede).add(desde.div(max(l, 0.15)).mul(chorro)));
    rapidez.assign(rapidez.mul(cede).add(chorro.mul(0.35)));

    const q = p.sub(this.uArrastre);
    const ruido = mx_noise_vec3(q.mul(1.1)).add(mx_noise_vec3(q.mul(2.7).add(17)).mul(0.5));
    return total.add(ruido.mul(rapidez).mul(this.uTurbulencia).mul(mix(float(1), this.uBrillo.mul(1.2).add(0.4), this.uMusica)));
  });
}
