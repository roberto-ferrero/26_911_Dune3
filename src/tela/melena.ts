import * as THREE from 'three/webgpu';
import {
  Fn, If, Loop, cross, dot, float, instanceIndex, instancedArray, int, length, max, min, mix, normalize, positionGeometry, smoothstep, uint, uniform, vec3, vec4, attribute,
} from 'three/tsl';
import type { Pose } from '../escena/pose';
import type { Cuerpo } from './cuerpo';
import type { Viento } from './viento';

export interface Guias { puntos: Float32Array; cuantas: number; nudos: number }

/** Pasos por fotograma. Con el largo impuesto nudo a nudo, bastan pocos. */
const PASOS = 6;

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
 * La melena como un haz de guías que cuelgan de la cabeza. Cada guía se recorre de la
 * raíz a la punta en un solo hilo de la GPU: vuela con el viento, vuelve a su caída y
 * no atraviesa el cuerpo. Las hebras que se dibujan viajan con la guía de su mechón.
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

  constructor(private guias: Guias, private pose: Pose, cuerpo: Cuerpo, viento: Viento) {
    const { cuantas, nudos, puntos } = guias;
    this.kCabeza = pose.hueso('head');
    this.kPecho = pose.hueso('spine01');
    // xyz en la pose alzada y lo que mide el tramo que llega a cada nudo
    const datos = new Float32Array(cuantas * nudos * 4);
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let g = 0; g < cuantas; g++) {
      for (let i = 0; i < nudos; i++) {
        const k = g * nudos + i;
        b.fromArray(puntos, k * 3);
        datos.set([b.x, b.y, b.z, i ? a.distanceTo(b) : 0], k * 4);
        a.copy(b);
      }
    }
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

    // Lo que toca el pelo, por extremos de las cápsulas del cuerpo: brazos hasta el codo, línea de los hombros y cráneo
    const capsulas: [desde: number, hasta: number, radio: number][] = [[0, 1, 0.05], [8, 9, 0.05], [0, 8, 0.052], [16, 17, 0.082]];
    this.paso = Fn(() => {
      const base = instanceIndex.mul(nudos).toVar();
      const azar = instanceIndex.toFloat().mul(0.6180339).fract().toVar();
      // Casi todo el pelo pesa; unos pocos mechones sueltos vuelan más
      const ligero = azar.pow(4).mul(1.2).add(0.7).toVar();
      const dt = this.uDt.div(PASOS).toVar();
      Loop({ start: int(0), end: int(PASOS), type: 'int', condition: '<' }, ({ i: s }) => {
        const fase = s.toFloat().add(1).div(PASOS).toVar();
        const previo = vec3(0).toVar(), tramo = vec3(0).toVar(), tramoQuieto = vec3(0).toVar(), quietoPrevio = vec3(0).toVar();
        Loop({ start: int(0), end: int(nudos), type: 'int', condition: '<' }, ({ i }) => {
          const k = base.add(i.toUint()).toVar();
          const r = bReposo.element(k).toVar();
          const quieto = lugar(r.xyz, fase).toVar();
          const x = vec3(quieto).toVar();
          const t = i.toFloat().div(nudos - 1).toVar();
          If(i.greaterThan(1), () => {
            const a = bActual.element(k).xyz.toVar();
            const vel = bVel.element(k).xyz.toVar();
            const w = viento.en(a, azar.mul(6), t.mul(0.5)).toVar();
            const arrastre = ligero.mul(t.mul(0.75).add(0.1)).toVar();
            // Vuelve a su caída como un péndulo: firme junto a la raíz, suelto en la punta
            const muelle = mix(float(420), float(17), smoothstep(0.05, 0.75, t)).toVar();
            const freno = muelle.sqrt().mul(0.42).add(arrastre).toVar();
            vel.assign(vel.add(quieto.sub(a).mul(muelle).add(w.mul(arrastre)).mul(dt)).div(freno.mul(dt).add(1)));
            x.assign(a.add(vel.mul(dt)));
            const libre = vec3(x).toVar();
            // Una hebra no se dobla en ángulo: cada tramo tiende a seguir la curva del anterior
            const seguido = girar(quieto.sub(quietoPrevio), normalize(tramoQuieto), normalize(tramo)).toVar();
            x.assign(mix(x, previo.add(seguido), mix(float(0.4), float(0.16), t)));
            // Lo que se aparta de la cabeza en reposo, y un poco más
            const sujeto = length(r.xyz.sub(vec3(0, 1.595, r.z.clamp(-0.075, -0.02)))).add(0.006).toVar();
            const tensar = () => { const d = x.sub(previo).toVar(); x.assign(previo.add(d.mul(r.w.div(max(length(d), 1e-5))))); };
            tensar();
            cuerpo.fueraDelTronco(x, fase, 0.004, () => undefined, 1.37);
            for (const [c0, c1, radio] of capsulas) {
              const e0 = cuerpo.extremo(c0, fase), e = cuerpo.extremo(c1, fase).sub(e0).toVar();
              const h = x.sub(e0.add(e.mul(dot(x.sub(e0), e).div(dot(e, e)).clamp(0, 1)))).toVar();
              const d = max(length(h), 1e-5).toVar();
              x.addAssign(h.div(d).mul(max(float(radio).sub(d), 0)));
              // El velo sujeta el pelo contra la cabeza: solo se suelta más abajo
              if (c0 === 16) {
                const nuca = min(e0.y, e0.y.add(e.y));
                x.subAssign(h.div(d).mul(max(d.sub(mix(float(0.4), sujeto, smoothstep(-0.03, 0.03, x.y.sub(nuca)))), 0)));
              }
            }
            tensar();
            const tope = (v: Vec3) => v.mul(min(1, float(3).div(max(length(v), 1e-4))));
            vel.assign(x.sub(a).div(max(dt, 1e-5)));
            bVel.element(k).assign(vec4(tope(vel), 0));
            // Al tirar de un nudo, el anterior siente el tirón contrario. Sin esto la hebra ganaría energía y daría latigazos
            const antes = k.sub(uint(1));
            bVel.element(antes).assign(vec4(tope(bVel.element(antes).xyz.sub(x.sub(libre).mul(0.85).div(max(dt, 1e-5)))), 0));
          });
          bActual.element(k).assign(vec4(x, 0));
          tramo.assign(x.sub(previo));
          tramoQuieto.assign(quieto.sub(quietoPrevio));
          quietoPrevio.assign(quieto);
          previo.assign(x);
        });
      });
    })().compute(cuantas);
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
