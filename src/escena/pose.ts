import * as THREE from 'three/webgpu';
import { Vida } from './vida';
import { Fn, attribute, int, mat3, normalGeometry, positionGeometry, uniform, uniformArray, varying, vec3, vec4 } from 'three/tsl';

/** Marcos de cada hueso en las dos poses, tal como salen de Blender. */
export interface Esqueleto {
  huesos: string[];
  padres: number[];
  alzada: { pos: number[][]; rot: number[][][] };
  relajada: { pos: number[][]; rot: number[][][] };
}

interface Marco { pos: THREE.Vector3; giro: THREE.Quaternion }

/** Centro del tórax, que apenas se mueve al respirar: la espalda se ensancha menos que el pecho. */
const CENTRO = new THREE.Vector3(0, 1.22, -0.05);

const suave = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (t * 6 - 15) + 10); };

/**
 * Tramo del gesto, de 0 a 1, en que se mueve cada hueso. La cabeza y los hombros
 * abren el movimiento; codos, muñecas y manos llegan después, como arrastradas.
 */
const TRAMOS: [nombre: string, desde: number, hasta: number][] = [
  ['clavicle', 0.05, 0.75], ['upperarm01', 0.08, 0.88], ['upperarm02', 0.1, 0.9], ['lowerarm01', 0.2, 0.95], ['lowerarm02', 0.22, 0.96], ['wrist', 0.38, 1],
  ['finger1', 0.42, 1], ['finger2', 0.4, 0.98], ['finger3', 0.44, 1], ['finger4', 0.47, 1], ['finger5', 0.5, 1],
  ['neck01', 0, 0.72], ['neck02', 0, 0.76], ['head', 0, 0.82],
];
const tramoDe = (hueso: string) => TRAMOS.find(([n]) => hueso.startsWith(n)) ?? ['', 0, 1] as const;

/**
 * Lleva a la mujer de la pose relajada a la de brazos alzados. Cada vértice conoce
 * las dos poses reales: a mitad de camino se mezclan ya giradas por el hueso, y en
 * los extremos la forma es exacta, sin las articulaciones hundidas del esqueleto simple.
 */
export class Pose {
  /** 0 = relajada, 1 = brazos alzados. */
  gesto = 1;
  /** De la pose alzada, y de la relajada, a la actual. */
  readonly desdeAlzada: THREE.Matrix4[];
  readonly desdeRelajada: THREE.Matrix4[];
  /** Avance de cada hueso en el gesto. */
  readonly avance: number[];

  private uAlzada;
  private uRelajada;
  private a: Marco[];
  private b: Marco[];
  private localA: THREE.Quaternion[];
  private localB: THREE.Quaternion[];
  private brazo: THREE.Vector3[];
  private invA: THREE.Matrix4[];
  private invB: THREE.Matrix4[];
  private actual: Marco[];
  private pecho = new THREE.Matrix4();
  /** Respiración, balanceo, mirada y parpadeo. */
  readonly vida = new Vida();
  readonly uParpado = uniform(0);
  readonly uBoca = uniform(0);
  /** Por hueso, el eje en que se flexiona si es un dedo. */
  private dedos: ({ lado: 'L' | 'R'; numero: number; falange: number; eje: THREE.Vector3 } | null)[];

  constructor(readonly esqueleto: Esqueleto) {
    const { huesos, padres } = esqueleto;
    const leer = (p: Esqueleto['alzada']): Marco[] => huesos.map((_, k) => {
      const r = p.rot[k];
      const m = new THREE.Matrix4().set(r[0][0], r[0][1], r[0][2], 0, r[1][0], r[1][1], r[1][2], 0, r[2][0], r[2][1], r[2][2], 0, 0, 0, 0, 1);
      return { pos: new THREE.Vector3().fromArray(p.pos[k]), giro: new THREE.Quaternion().setFromRotationMatrix(m).normalize() };
    });
    this.a = leer(esqueleto.alzada);
    this.b = leer(esqueleto.relajada);
    const local = (l: Marco[]) => l.map((h, k) => (k ? l[padres[k]].giro.clone().invert().multiply(h.giro) : h.giro.clone()));
    this.localA = local(this.a);
    this.localB = local(this.b);
    this.brazo = this.a.map((h, k) => (k ? h.pos.clone().sub(this.a[padres[k]].pos).applyQuaternion(this.a[padres[k]].giro.clone().invert()) : h.pos.clone()));
    const uno = new THREE.Vector3(1, 1, 1);
    const inversa = (l: Marco[]) => l.map((h) => new THREE.Matrix4().compose(h.pos, h.giro, uno).invert());
    this.invA = inversa(this.a);
    this.invB = inversa(this.b);
    this.actual = this.a.map((h) => ({ pos: h.pos.clone(), giro: h.giro.clone() }));
    this.dedos = huesos.map((nombre, k) => {
      const d = /^finger(\d)-(\d)\.([LR])$/.exec(nombre);
      if (!d) return null;
      const lado = d[3] as 'L' | 'R';
      // Del meñique al índice: girar en ese eje cierra la mano
      const eje = this.a[this.hueso(`finger5-1.${lado}`)].pos.clone().sub(this.a[this.hueso(`finger2-1.${lado}`)].pos).normalize().multiplyScalar(lado === 'L' ? 1 : -1);
      return { lado, numero: +d[1], falange: +d[2], eje: eje.applyQuaternion(this.a[k].giro.clone().invert()) };
    });
    this.avance = huesos.map(() => 1);
    this.desdeAlzada = huesos.map(() => new THREE.Matrix4());
    this.desdeRelajada = huesos.map(() => new THREE.Matrix4());
    this.uAlzada = uniformArray(huesos.map(() => new THREE.Matrix4()), 'mat4');
    this.uRelajada = uniformArray(huesos.map(() => new THREE.Matrix4()), 'mat4');
    this.actualizar();
  }

  /** `dt` hace correr la respiración y el balanceo; con 0 solo se recoloca. */
  actualizar(dt = 0) {
    const { huesos, padres } = this.esqueleto;
    const { vida } = this;
    vida.avanzar(dt, this.gesto);
    const m = new THREE.Matrix4(), uno = new THREE.Vector3(1, 1, 1), q = new THREE.Quaternion(), e = new THREE.Euler(), eje = new THREE.Vector3();
    const alzadas = this.uAlzada.array as THREE.Matrix4[], relajadas = this.uRelajada.array as THREE.Matrix4[];
    const RAD = Math.PI / 180;
    huesos.forEach((nombre, k) => {
      const [, desde, hasta] = tramoDe(nombre);
      const s = k ? suave((this.gesto - desde) / (hasta - desde)) : 1;
      this.avance[k] = s;
      const h = this.actual[k];
      if (k) {
        const p = this.actual[padres[k]];
        h.pos.copy(this.brazo[k]).applyQuaternion(p.giro).add(p.pos);
        h.giro.copy(p.giro).multiply(q.slerpQuaternions(this.localB[k], this.localA[k], s));
      } else {
        h.pos.copy(this.a[0].pos);
        h.giro.copy(this.a[0].giro);
      }
      const dedo = this.dedos[k];
      if (dedo) h.giro.multiply(q.setFromAxisAngle(eje.copy(dedo.eje), vida.dedo(dedo.lado, dedo.numero, dedo.falange, this.gesto) * RAD));
      else {
        const [x, y, z] = vida.giro(nombre, this.gesto);
        h.giro.premultiply(q.setFromEuler(e.set(x * RAD, y * RAD, z * RAD)));
      }
      m.compose(h.pos, h.giro, uno);
      this.desdeAlzada[k].multiplyMatrices(m, this.invA[k]);
      this.desdeRelajada[k].multiplyMatrices(m, this.invB[k]);
      if (nombre === 'spine01') {
        // El tórax se llena de aire alrededor de su centro. En las dos poses está en el mismo sitio.
        vida.torax(eje);
        this.pecho.makeScale(eje.x, eje.y, eje.z).setPosition(0, (1 - eje.y) * CENTRO.y, (1 - eje.z) * CENTRO.z);
        this.desdeAlzada[k].multiply(this.pecho);
        this.desdeRelajada[k].multiply(this.pecho);
      }
      // El avance viaja en la última fila, que en una matriz de giro y traslado no se usa
      alzadas[k].copy(this.desdeAlzada[k]).elements[3] = s;
      relajadas[k].copy(this.desdeRelajada[k]);
    });
    this.uParpado.value = vida.parpado;
    this.uBoca.value = vida.boca;
  }

  hueso(nombre: string) { return this.esqueleto.huesos.indexOf(nombre); }

  /** Punto que viaja con un solo hueso, dado en la pose alzada. */
  conHueso(k: number, p: readonly number[], destino: THREE.Vector3) {
    return destino.fromArray(p as number[]).applyMatrix4(this.desdeAlzada[k]);
  }

  /** Nodos para una malla con las dos poses y los pesos de sus huesos. Con `cara`, también sus gestos. */
  nodos(cara = false) {
    const h = attribute<'uvec4'>('hueso', 'uvec4'), w = attribute<'vec4'>('peso', 'vec4');
    const otra = attribute<'vec3'>('relajada', 'vec3'), otraNormal = attribute<'vec3'>('relajadaNormal', 'vec3');
    const suma = <T extends 'vec3'>(f: (A: THREE.Node<'mat4'>, B: THREE.Node<'mat4'>, s: THREE.Node<'float'>) => THREE.Node<T>) => Fn(() => {
      const r = vec3(0).toVar();
      for (const c of ['x', 'y', 'z', 'w'] as const) {
        const A = this.uAlzada.element(int(h[c])) as unknown as THREE.Node<'mat4'>;
        const B = this.uRelajada.element(int(h[c])) as unknown as THREE.Node<'mat4'>;
        const s = (A as unknown as { element(i: THREE.Node): THREE.Node<'vec4'> }).element(int(0)).w;
        r.addAssign(f(A, B, s).mul(w[c]));
      }
      return r;
    })();
    const girar = (v: THREE.Node<'vec3'>) => suma((A) => A.mul(vec4(v, 0)).xyz);
    let posicion: THREE.Node<'vec3'> = suma((A, B, s) => A.mul(vec4(positionGeometry, 1)).xyz.mul(s).add(B.mul(vec4(otra, 1)).xyz.mul(s.oneMinus())));
    if (cara) {
      const mueve = attribute<'vec3'>('parpado', 'vec3').mul(this.uParpado).add(attribute<'vec3'>('boca', 'vec3').mul(this.uBoca));
      posicion = posicion.add(this.nodoHueso('head').mul(vec4(mueve, 0)).xyz);
    }
    const normal = varying(suma((A, B, s) => A.mul(vec4(normalGeometry, 0)).xyz.mul(s).add(B.mul(vec4(otraNormal, 0)).xyz.mul(s.oneMinus()))));
    // Gira al presente el relieve, que se calcula siempre sobre la pose alzada
    const giro = mat3(varying(girar(vec3(1, 0, 0))), varying(girar(vec3(0, 1, 0))), varying(girar(vec3(0, 0, 1))));
    return { posicion, normal, giro };
  }

  /** Matriz de un hueso, desde la pose alzada. La última fila lleva otro dato: úsese solo xyz. */
  nodoHueso(nombre: string) { return this.uAlzada.element(int(this.hueso(nombre))) as unknown as THREE.Node<'mat4'>; }
}

/** Un punto de costura: sigue al vértice de la mujer que tiene más cerca. */
export interface Costura { alzada: THREE.Vector3; relajada: THREE.Vector3; huesos: number[]; pesos: number[] }

/** Une cada punto, dado en la pose alzada, a la malla más próxima. */
export function coser(puntos: THREE.Vector3[], mallas: THREE.BufferGeometry[], pose: Pose): Costura[] {
  // Rejilla de 4 cm: con miles de puntos y vértices, buscar entre todos tardaría segundos
  const LADO = 0.04;
  const clave = (x: number, y: number, z: number) => `${Math.floor(x / LADO)},${Math.floor(y / LADO)},${Math.floor(z / LADO)}`;
  const casillas = new Map<string, [number, number][]>();
  mallas.forEach((g, m) => {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const c = clave(p.getX(i), p.getY(i), p.getZ(i));
      (casillas.get(c) ?? casillas.set(c, []).get(c)!).push([m, i]);
    }
  });
  const q = new THREE.Vector3();
  const giros = pose.esqueleto.alzada.rot.map((ra, k) => {
    const rb = pose.esqueleto.relajada.rot[k];
    const de = (r: number[][]) => new THREE.Matrix4().set(r[0][0], r[0][1], r[0][2], 0, r[1][0], r[1][1], r[1][2], 0, r[2][0], r[2][1], r[2][2], 0, 0, 0, 0, 1);
    return de(rb).multiply(de(ra).transpose());
  });
  return puntos.map((punto) => {
    let mejor: [number, number] | null = null, menor = Infinity;
    for (let radio = 1; radio <= 4 && !mejor; radio++) {
      for (let a = -radio; a <= radio; a++) for (let b = -radio; b <= radio; b++) for (let c = -radio; c <= radio; c++) {
        for (const [m, i] of casillas.get(clave(punto.x + a * LADO, punto.y + b * LADO, punto.z + c * LADO)) ?? []) {
          const d = q.fromBufferAttribute(mallas[m].attributes.position, i).distanceToSquared(punto);
          if (d < menor) { menor = d; mejor = [m, i]; }
        }
      }
    }
    // Lejos de la piel, como en la cintura de la falda, no se mueve
    if (!mejor) return { alzada: punto, relajada: punto, huesos: [0], pesos: [1] };
    const g = mallas[mejor[0]].attributes, i = mejor[1];
    const huesos = [0, 1, 2, 3].map((k) => g.hueso.array[i * 4 + k]);
    const pesos = [0, 1, 2, 3].map((k) => g.peso.array[i * 4 + k] / 255);
    const separa = punto.clone().sub(q.fromBufferAttribute(g.position, i));
    const relajada = new THREE.Vector3().fromBufferAttribute(g.relajada, i);
    huesos.forEach((h, k) => relajada.addScaledVector(separa.clone().transformDirection(giros[h]).multiplyScalar(separa.length()), pesos[k]));
    return { alzada: punto, relajada, huesos, pesos };
  });
}

/** Una costura rígida: un punto, dado en la pose alzada, que va con un solo hueso. */
export function fijarAHueso(punto: THREE.Vector3, hueso: string, pose: Pose): Costura {
  const k = pose.hueso(hueso);
  const relajada = pose.conHueso(k, punto.toArray(), new THREE.Vector3()).applyMatrix4(pose.desdeRelajada[k].clone().invert());
  return { alzada: punto, relajada, huesos: [k], pesos: [1] };
}

/** Posición actual de una costura. */
export function situar(c: Costura, pose: Pose, destino: THREE.Vector3) {
  destino.set(0, 0, 0);
  const v = new THREE.Vector3();
  c.huesos.forEach((h, k) => {
    const w = c.pesos[k], s = pose.avance[h];
    if (!w) return;
    destino.addScaledVector(v.copy(c.alzada).applyMatrix4(pose.desdeAlzada[h]), w * s);
    destino.addScaledVector(v.copy(c.relajada).applyMatrix4(pose.desdeRelajada[h]), w * (1 - s));
  });
  return destino;
}
