import * as THREE from 'three/webgpu';
import {
  Fn, Loop, cross, dot, float, instanceIndex, instancedArray, int, length, max, min, mix, normalize, positionGeometry, smoothstep, uniform, vec4, attribute,
} from 'three/tsl';
import type { Pose } from '../escena/pose';
import type { Viento } from './viento';

export interface Guias { puntos: Float32Array; cuantas: number; nudos: number }

/** Pasos de la simulación por fotograma. */
const PASOS = 4;

type Mat4 = THREE.Node<'mat4'>;
type Vec3 = THREE.Node<'vec3'>;

/** Gira `v` lo mismo que hace falta para llevar la dirección `a` a la `b`. */
const girar = (v: Vec3, a: Vec3, b: Vec3) => {
  const c = dot(a, b), k = cross(a, b).toVar();
  return v.mul(c).add(cross(k, v)).add(k.mul(dot(k, v)).div(max(c.add(1), 0.05)));
};

/** Cuánto sigue el pelo a la cabeza: todo en la raíz, nada donde descansa en la espalda. */
const sigue = (y: THREE.Node<'float'>) => smoothstep(1.28, 1.54, y);

/**
 * La melena como un haz de guías que cuelgan de la cabeza, ceden un poco con el viento y
 * vuelven a su caída. Las hebras que se dibujan viajan con la guía de su mechón.
 */
export class Melena {
  private reposo;
  private actual;
  private paso: THREE.ComputeNode;
  private inicio: THREE.ComputeNode;
  private uDt = uniform(1 / 60);
  private cabezaAntes = uniform(new THREE.Matrix4());
  private cabeza = uniform(new THREE.Matrix4());
  private pechoAntes = uniform(new THREE.Matrix4());
  private pecho = uniform(new THREE.Matrix4());
  private reiniciar = true;
  private kCabeza: number;
  private kPecho: number;

  constructor(private guias: Guias, private pose: Pose, viento: Viento) {
    const { cuantas, nudos, puntos } = guias;
    this.kCabeza = pose.hueso('head');
    this.kPecho = pose.hueso('spine01');
    const datos = new Float32Array(cuantas * nudos * 4); // en la pose alzada
    for (let k = 0; k < cuantas * nudos; k++) datos.set(puntos.subarray(k * 3, k * 3 + 3), k * 4);
    const bReposo = this.reposo = instancedArray(datos, 'vec4');
    const bActual = this.actual = instancedArray(cuantas * nudos, 'vec4');
    const bVel = instancedArray(cuantas * nudos, 'vec4');

    const lugar = (p: Vec3, fase: THREE.Node<'float'>) => {
      const en = (m: THREE.Node) => (m as Mat4).mul(vec4(p, 1)).xyz;
      return mix(mix(en(this.pechoAntes), en(this.pecho), fase), mix(en(this.cabezaAntes), en(this.cabeza), fase), sigue(p.y));
    };

    this.inicio = Fn(() => {
      bActual.element(instanceIndex).assign(vec4(lugar(bReposo.element(instanceIndex).xyz, float(1)), 0));
      bVel.element(instanceIndex).assign(vec4(0));
    })().compute(cuantas * nudos);

    // Lleva un peinado: cada nudo es un péndulo firme alrededor de su sitio. Todos reciben
    // el mismo viento, así que el pelo se mece en bloque y solo cede, un par de centímetros como mucho, en la punta
    this.paso = Fn(() => {
      const r = bReposo.element(instanceIndex).toVar();
      const t = instanceIndex.mod(nudos).toFloat().div(nudos - 1).toVar();
      const x = bActual.element(instanceIndex).xyz.toVar();
      const vel = bVel.element(instanceIndex).xyz.toVar();
      const dt = this.uDt.div(PASOS).toVar();
      const w = viento.en(r.xyz, float(0), t.mul(0.5)).toVar();
      const arrastre = t.mul(t).mul(0.25).toVar();
      const muelle = mix(float(420), float(70), smoothstep(0.35, 1, t)).toVar();
      const freno = muelle.sqrt().mul(0.7).toVar();
      Loop({ start: int(0), end: int(PASOS), type: 'int', condition: '<' }, ({ i }) => {
        const quieto = lugar(r.xyz, i.toFloat().add(1).div(PASOS)).toVar();
        vel.assign(vel.add(quieto.sub(x).mul(muelle).add(w.mul(arrastre)).mul(dt)).div(freno.mul(dt).add(1)));
        const aparte = x.add(vel.mul(dt)).sub(quieto).toVar();
        aparte.z.assign(min(aparte.z, 0.002)); // nunca hacia la espalda
        x.assign(quieto.add(aparte.mul(min(1, t.mul(t).mul(0.03).add(0.001).div(max(length(aparte), 1e-5))))));
      });
      bActual.element(instanceIndex).assign(vec4(x, 0));
      bVel.element(instanceIndex).assign(vec4(vel, 0));
    })().compute(cuantas * nudos);
  }

  avanzar(renderer: THREE.WebGPURenderer, dt: number) {
    const { desdeAlzada } = this.pose;
    this.cabezaAntes.value.copy(this.cabeza.value);
    this.pechoAntes.value.copy(this.pecho.value);
    this.cabeza.value.copy(desdeAlzada[this.kCabeza]);
    this.pecho.value.copy(desdeAlzada[this.kPecho]);
    if (this.reiniciar) {
      this.reiniciar = false;
      renderer.compute(this.inicio);
      return;
    }
    this.uDt.value = Math.min(dt, 1 / 20);
    renderer.compute(this.paso);
  }

  /** Posición y tangente de un nudo de hebra, que conserva su sitio alrededor de la guía. */
  nodos() {
    const n = this.guias.nudos;
    // Punto y dirección de la guía en un lugar cualquiera entre dos nudos, sobre la curva que pasa por ellos
    const curva = (b: typeof this.reposo, lugar: THREE.Node<'float'>) => {
      const k = lugar.add(0.01).floor().toVar(), f = lugar.sub(k).max(0).toVar();
      const raiz = k.add(0.5).div(n).floor().mul(n).toVar();
      const nudo = (d: number) => b.element(k.add(d).clamp(raiz, raiz.add(n - 1)).toInt()).xyz.toVar();
      const p0 = nudo(-1), p1 = nudo(0), p2 = nudo(1), p3 = nudo(2);
      const c1 = p2.sub(p0).toVar();
      const c2 = p0.mul(2).sub(p1.mul(5)).add(p2.mul(4)).sub(p3).toVar();
      const c3 = p1.sub(p2).mul(3).add(p3).sub(p0).toVar();
      return {
        punto: p1.add(c1.add(c2.add(c3.mul(f)).mul(f)).mul(f).mul(0.5)).toVar(),
        rumbo: normalize(c1.add(c2.mul(f).mul(2)).add(c3.mul(f).mul(f).mul(3))).toVar(),
      };
    };
    // Cada nodo del sombreador se crea dentro de su función: compartirlos entre dos deja variables sin calcular
    const seguir = (v: (reposo: Vec3) => Vec3) => {
      const lugar = attribute<'vec2'>('guia', 'vec2').x.toVar();
      const quieta = curva(this.reposo, lugar), viva = curva(this.actual, lugar);
      const s = sigue(positionGeometry.y).toVar();
      const orientar = (d: Vec3) => mix((this.pecho as unknown as Mat4).mul(vec4(d, 0)).xyz, (this.cabeza as unknown as Mat4).mul(vec4(d, 0)).xyz, s);
      return { punto: viva.punto, giro: girar(orientar(v(quieta.punto)).toVar(), normalize(orientar(quieta.rumbo)).toVar(), viva.rumbo) };
    };
    return {
      posicion: Fn(() => { const { punto, giro } = seguir((reposo) => positionGeometry.sub(reposo)); return punto.add(giro); })(),
      tangente: Fn(() => normalize(seguir(() => attribute<'vec3'>('tangente', 'vec3')).giro))(),
    };
  }

  liberar() { this.inicio.dispose(); this.paso.dispose(); }
}

/** Lo mismo sin simulación: las raíces siguen a la cabeza y las puntas, a la espalda. */
export function melenaQuieta(pose: Pose) {
  const s = sigue(positionGeometry.y);
  const llevar = (v: Vec3, w: number) => mix(pose.nodoHueso('spine01').mul(vec4(v, w)).xyz, pose.nodoHueso('head').mul(vec4(v, w)).xyz, s);
  return { posicion: llevar(positionGeometry, 1), tangente: normalize(llevar(attribute<'vec3'>('tangente', 'vec3'), 0)) };
}
