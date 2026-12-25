import * as THREE from 'three/webgpu';
import {
  Fn, If, abs, cross, dot, float, instanceIndex, instancedArray, int, length, max, min, sqrt, uniform, vec3, vec4,
} from 'three/tsl';
import { coser, fijarAHueso, situar, type Costura, type Pose } from '../escena/pose';
import { Cuerpo, chocar } from './cuerpo';
import type { Parche } from './parches';

/** Lleva un punto, en la pose alzada, a la superficie de una cabeza. */
export type Asentar = (p: THREE.Vector3) => THREE.Vector3;
import type { Viento } from './viento';

/** Paso fijo de la simulación, en segundos. Pequeño para que la tela no se estire. */
const PASO = 1 / 900;
/** Límite de pasos por fotograma: si el equipo no llega, la tela va más lenta en vez de bloquearse. */
const MAX_PASOS = 45;
/** Aceleración máxima que transmite el viento, en m/s². */
const EMPUJE_MAX = 700;

export interface AjustesTela {
  peso: number; // g/m²
  rigidez: number; // 0 a 1, resistencia a doblarse
  velocidad: number; // 1 = tiempo real
}

export const TELA_INICIAL: AjustesTela = { peso: 35, rigidez: 0.45, velocidad: 0.6 };

/**
 * Vecinos de cada partícula en la rejilla: [Δi, Δj, peso, solo si se estira].
 * Los lejanos no impiden doblarse: llevan la tensión a lo largo de la tira en pocos pasos.
 */
const NADIE = 0xffffffff;
/** Marca de parche cerrado en `info`. */
const CERRADO = 0x8000;
type Vecino = [number, number, 'tejido' | 'sesgo' | 'pliegue' | 'lejano'];
const VECINOS: Vecino[] = [
  [1, 0, 'tejido'], [-1, 0, 'tejido'], [0, 1, 'tejido'], [0, -1, 'tejido'],
  [1, 1, 'sesgo'], [1, -1, 'sesgo'], [-1, 1, 'sesgo'], [-1, -1, 'sesgo'],
  [2, 0, 'pliegue'], [-2, 0, 'pliegue'], [0, 2, 'pliegue'], [0, -2, 'pliegue'],
  [5, 0, 'lejano'], [-5, 0, 'lejano'], [16, 0, 'lejano'], [-16, 0, 'lejano'], [0, 5, 'lejano'], [0, -5, 'lejano'],
];

/**
 * Tela por dinámica basada en posiciones, entera en la GPU. Cada partícula reúne
 * las correcciones de sus vecinos (Jacobi), sin escrituras cruzadas entre hilos.
 */
export class SimuladorTela {
  readonly total: number;
  /** Una malla por tejido; comparten las posiciones. */
  readonly geometrias: { gasa: THREE.BufferGeometry; raso: THREE.BufferGeometry };
  readonly actual;
  readonly info;

  private uDensidad = uniform(0.035);
  private uPliegue = uniform(0.1);
  private uPasos = uniform(1);
  private cuerpo: Cuerpo;
  private costuras: Costura[];
  private cosidas: Costura[]; // las de la mujer
  private delVelo = new Set<number>();
  private destinos: THREE.StorageBufferNode<'vec4'>;
  private mover: THREE.ComputeNode;
  private inicio: THREE.ComputeNode;
  private soplar: THREE.ComputeNode;
  private paso: THREE.ComputeNode[];
  private pendiente = 0;
  private reiniciarAntes = true;

  constructor(readonly parches: Parche[], viento: Viento, private ajustes: AjustesTela, private mujer: { pose: Pose; mallas: THREE.BufferGeometry[] }) {
    this.total = parches.reduce((n, p) => n + p.nu * p.nv, 0);
    const n = this.total;
    const pos0 = new Float32Array(n * 4); // xyz, masa inversa
    const reposo = new Float32Array(n * 4); // rigidez relativa; cuánto la levanta el viento; distancia máxima a la sujeción; peso relativo
    const info = new Uint32Array(n * 4); // i, j, nu << 16 | cerrado << 15 | nv, primer índice del parche
    const V = VECINOS.length;
    const vecinos = new Uint32Array(n * V); // índice de cada vecino, o NADIE
    const largos = new Float32Array(n * V); // distancia a la que descansa
    const uv = new Float32Array(n * 2);
    const indices = { gasa: [] as number[], raso: [] as number[] };
    const banda = new Float32Array(n);
    const sujetas: number[] = [], puntos: THREE.Vector3[] = [];
    let base = 0;
    for (const p of parches) {
      for (let i = 0; i < p.nu; i++) {
        for (let j = 0; j < p.nv; j++) {
          const k = base + i * p.nv + j;
          const q = p.posicion(i, j);
          const sujeta = i === 0 || (p.dosExtremos && i === p.nu - 1);
          pos0.set([q.x, q.y, q.z, sujeta ? 0 : 1], k * 4);
          if (sujeta) {
            if (i === 0 && p.nombre.startsWith('velo')) this.delVelo.add(sujetas.length);
            sujetas.push(k);
            puntos.push(q);
          }
          banda[k] = p.banda;
          const u = (i / (p.nu - 1)) * p.largo;
          reposo.set([p.rigidez, p.tejido === 'raso' ? 0.15 : 1, u, p.peso], k * 4);
          info.set([i, j, (p.nu << 16) | (p.cerrado ? CERRADO : 0) | p.nv, base], k * 4);
          VECINOS.forEach(([di, dj], w) => {
            const ii = i + di;
            const jj = p.cerrado ? (j + dj + p.nv) % p.nv : j + dj;
            const existe = ii >= 0 && ii < p.nu && jj >= 0 && jj < p.nv;
            vecinos[k * V + w] = existe ? base + ii * p.nv + jj : NADIE;
            if (existe) largos[k * V + w] = p.distancia(i, ii, dj);
          });
          uv.set([i / (p.nu - 1), j / (p.nv - 1)], k * 2);
          if (i < p.nu - 1 && (p.cerrado || j < p.nv - 1)) {
            const d = j < p.nv - 1 ? 1 : 1 - p.nv;
            indices[p.tejido].push(k, k + d, k + p.nv, k + d, k + p.nv + d, k + p.nv);
          }
        }
      }
      base += p.nu * p.nv;
    }

    // Cada costura sigue a la piel o al vestido que tiene debajo
    this.cuerpo = new Cuerpo(mujer.pose);
    this.costuras = this.cosidas = coser(puntos, mujer.mallas, mujer.pose);
    this.destinos = instancedArray(sujetas.length, 'vec4');
    const bSujetas = instancedArray(new Uint32Array(sujetas), 'uint');
    const bBanda = instancedArray(banda, 'float');
    const bFase = instancedArray(1, 'float'); // avance dentro del fotograma, de 0 a 1
    const bInicial = instancedArray(pos0, 'vec4');
    const bReposo = instancedArray(reposo, 'vec4');
    const bInfo = instancedArray(info, 'uvec4');
    const bVecinos = instancedArray(vecinos, 'uint');
    const bLargos = instancedArray(largos, 'float');
    const bA = instancedArray(n, 'vec4'); // posición al empezar el paso
    const bB = instancedArray(n, 'vec4');
    const bC = instancedArray(n, 'vec4');
    const bVel = instancedArray(n, 'vec4');
    const bViento = instancedArray(n, 'vec4');
    this.actual = bA;
    this.info = bInfo;

    this.inicio = Fn(() => {
      const p = bInicial.element(instanceIndex);
      bA.element(instanceIndex).assign(p);
      bVel.element(instanceIndex).assign(vec4(0));
    })().compute(n);

    // El viento cambia despacio: basta calcularlo una vez por fotograma.
    this.soplar = Fn(() => {
      const r = bReposo.element(instanceIndex).toVar();
      const v = viento.en(bA.element(instanceIndex).xyz, bBanda.element(instanceIndex), r.z);
      bViento.element(instanceIndex).assign(vec4(v.mul(vec3(1, r.y, 1)), 0));
    })().compute(n);

    // Lo que avanza cada punto cosido en un paso. Los sujetos no usan su velocidad, y ahí se guarda.
    this.mover = Fn(() => {
      const k = bSujetas.element(instanceIndex);
      bVel.element(k).assign(vec4(this.destinos.element(instanceIndex).xyz.sub(bA.element(k).xyz).div(this.uPasos), 0));
      bFase.element(0).assign(0);
    })().compute(sujetas.length);

    const predecir = Fn(() => {
      const a = bA.element(instanceIndex).toVar();
      const vel = bVel.element(instanceIndex).xyz.toVar();
      const x = a.xyz.toVar();
      If(a.w.greaterThan(0), () => {
        const nrm = normalDe(bA, bInfo.element(instanceIndex), instanceIndex);
        const w = bViento.element(instanceIndex).xyz.sub(vel).toVar();
        // Arrastre cuadrático, resuelto de forma implícita para que nunca se desboque
        const k = float(0.5 * 1.2 * 1.25).div(this.uDensidad.mul(bReposo.element(instanceIndex).w));
        const wn = dot(w, nrm).toVar();
        // y con un tope suave: por encima, la tela real también cede y se pliega.
        const empuje = k.mul(wn).mul(wn);
        const fn = k.mul(abs(wn)).mul(PASO).div(empuje.div(EMPUJE_MAX).add(1));
        const wt = w.sub(nrm.mul(wn)).toVar();
        const ft = k.mul(0.05).mul(length(wt)).mul(PASO);
        vel.addAssign(nrm.mul(wn).mul(fn.div(fn.add(1))));
        vel.addAssign(wt.mul(ft.div(ft.add(1))));
        vel.y.subAssign(9.81 * PASO);
        x.addAssign(vel.mul(PASO));
      }).Else(() => { x.addAssign(vel); });
      If(instanceIndex.equal(0), () => { bFase.element(0).addAssign(float(1).div(this.uPasos)); });
      bB.element(instanceIndex).assign(vec4(x, a.w));
    })().compute(n);

    const pesos = { tejido: float(1), sesgo: float(0.35), pliegue: this.uPliegue, lejano: float(1.4) };
    const resolver = (de: typeof bB, a: typeof bB) => Fn(() => {
      const p = de.element(instanceIndex).toVar();
      const x = p.xyz.toVar();
      If(p.w.greaterThan(0), () => {
        const rigidez = bReposo.element(instanceIndex).x;
        const suma = vec3(0).toVar();
        const peso = float(0).toVar();
        VECINOS.forEach(([, , tipo], w) => {
          const lugar = instanceIndex.mul(V).add(w);
          const o = bVecinos.element(lugar).toVar();
          If(o.notEqual(NADIE), () => {
            const q = de.element(o).toVar();
            const d = q.xyz.sub(x).toVar();
            const l = max(length(d), 1e-6).toVar();
            const c = l.sub(bLargos.element(lugar)).toVar();
            const reparto = float(1).div(q.w.add(1)); // un vecino sujeto no cede
            const k = tipo === 'pliegue' ? pesos[tipo].mul(rigidez) : pesos[tipo];
            const aplicar = () => {
              suma.addAssign(d.div(l).mul(c).mul(reparto).mul(k));
              peso.addAssign(k);
            };
            if (tipo === 'lejano') If(c.greaterThan(0), aplicar);
            else aplicar();
          });
        });
        x.addAssign(suma.div(max(peso, 1e-4)).mul(1.35));
      });
      a.element(instanceIndex).assign(vec4(x, p.w));
    })().compute(n);

    const cerrar = Fn(() => {
      const a = bA.element(instanceIndex).toVar();
      If(a.w.greaterThan(0), () => {
        const x = bB.element(instanceIndex).xyz.toVar();
        const inf = bInfo.element(instanceIndex);
        // La sujeción limita lo lejos que puede llegar cada punto
        const ancla = bB.element(inf.w.add(inf.y)).xyz;
        const d = x.sub(ancla).toVar();
        const l = max(length(d), 1e-6);
        x.assign(ancla.add(d.mul(min(1, bReposo.element(instanceIndex).z.mul(1.01).div(l)))));

        const roce = float(0).toVar();
        chocar(x, roce, this.cuerpo, bFase.element(0));
        const vel = x.sub(a.xyz).div(PASO).mul(float(1).sub(roce)).mul(1 - 0.25 * PASO).toVar();
        const rapidez = length(vel);
        vel.mulAssign(min(1, float(25).div(max(rapidez, 1e-4))));
        bVel.element(instanceIndex).assign(vec4(vel, 0));
        bA.element(instanceIndex).assign(vec4(x, a.w));
      }).Else(() => { bA.element(instanceIndex).assign(bB.element(instanceIndex)); });
    })().compute(n);

    const ida = resolver(bB, bC);
    const vuelta = resolver(bC, bB);
    this.paso = [predecir, ida, vuelta, ida, vuelta, cerrar];

    const posicion = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    const uvs = new THREE.BufferAttribute(uv, 2);
    const geometria = (idx: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', posicion);
      g.setAttribute('uv', uvs);
      g.setIndex(idx);
      return g;
    };
    this.geometrias = { gasa: geometria(indices.gasa), raso: geometria(indices.raso) };
  }

  /**
   * Con el androide, el velo se cose a la coraza y la tela choca con una cabeza sin pelo.
   * `asentar` lleva un punto a la superficie de la coraza; sin él, vuelve a la mujer.
   */
  cambiarCabeza(asentar: Asentar | null) {
    this.costuras = this.cosidas.map((c, k) => (asentar && this.delVelo.has(k) ? fijarAHueso(asentar(c.alzada), 'head', this.mujer.pose) : c));
    this.cuerpo.cambiarCabeza(asentar ? 'androide' : 'mujer');
  }

  reiniciar() { this.reiniciarAntes = true; }

  /** Avanza `dt` segundos de reloj. Devuelve los pasos calculados. */
  avanzar(renderer: THREE.WebGPURenderer, viento: Viento, dt: number): number {
    if (this.reiniciarAntes) {
      this.reiniciarAntes = false;
      this.pendiente = 0;
      renderer.compute(this.inicio);
    }
    this.uDensidad.value = this.ajustes.peso / 1000;
    this.uPliegue.value = 0.02 + this.ajustes.rigidez * 0.8;
    this.pendiente += dt * this.ajustes.velocidad;
    let pasos = Math.floor(this.pendiente / PASO);
    if (pasos === 0) return 0;
    this.pendiente -= pasos * PASO;
    pasos = Math.min(pasos, MAX_PASOS);
    viento.avanzar(pasos * PASO);
    this.uPasos.value = pasos;
    this.cuerpo.mover();
    const lugar = this.destinos.value, p = new THREE.Vector3();
    this.costuras.forEach((c, k) => { situar(c, this.mujer.pose, p).toArray(lugar.array, k * 4); });
    lugar.needsUpdate = true;
    const cola = [this.mover, this.soplar];
    for (let k = 0; k < pasos; k++) cola.push(...this.paso);
    renderer.compute(cola);
    return pasos;
  }

  liberar() {
    for (const c of [this.inicio, this.mover, this.soplar, ...new Set(this.paso)]) c.dispose();
    this.geometrias.gasa.dispose();
    this.geometrias.raso.dispose();
  }
}

type BufferVec4 = THREE.StorageBufferNode<'vec4'>;

/** Normal de la rejilla en una partícula, por diferencias con sus vecinas. */
export function normalDe(b: BufferVec4, info: THREE.Node<'uvec4'>, indice: THREE.Node<'uint'>) {
  const inf = info.toVar();
  const k = int(indice);
  const i = int(inf.x), j = int(inf.y);
  const nu = int(inf.z.shiftRight(16)), nv = int(inf.z.bitAnd(0x7fff));
  const cerrado = inf.z.bitAnd(CERRADO).notEqual(0);
  const uno = int(1), cero = int(0);
  const arriba = k.add(i.add(1).lessThan(nu).select(nv, cero));
  const abajo = k.sub(i.greaterThan(0).select(nv, cero));
  const der = k.add(j.add(1).lessThan(nv).select(uno, cerrado.select(nv.sub(1).negate(), cero)));
  const izq = k.sub(j.greaterThan(0).select(uno, cerrado.select(nv.sub(1).negate(), cero)));
  const c = cross(b.element(arriba).xyz.sub(b.element(abajo).xyz), b.element(der).xyz.sub(b.element(izq).xyz)).toVar();
  return c.div(sqrt(max(dot(c, c), 1e-14)));
}
