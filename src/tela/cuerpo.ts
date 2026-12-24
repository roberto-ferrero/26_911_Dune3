import { If, abs, dot, float, length, max, min, mix, sign, vec2, vec3 } from 'three/tsl';
import type * as THREE from 'three/webgpu';
import { M } from '../escena/medidas';
import { CUERPO } from '../escena/figura';

/** Cuerpo y piernas como una elipse a cada altura: y, semiancho en x, semifondo en z, centro en z. */
const PERFIL: [number, number, number, number][] = [
  [0, 0.088, 0.11, 0.03], [0.06, 0.085, 0.085, 0.005], [0.15, 0.09, 0.045, -0.035], [0.34, 0.118, 0.055, -0.036],
  [0.5, 0.117, 0.06, -0.003], [0.66, 0.142, 0.073, 0.016], [0.8, 0.167, 0.09, 0.011], [0.9, 0.173, 0.104, -0.006],
  [0.98, 0.156, 0.1, 0.012], [1.06, 0.13, 0.087, 0.033], [1.14, 0.123, 0.088, 0.034], [1.22, 0.137, 0.1, 0.018],
  [1.3, 0.162, 0.11, -0.002], [1.36, 0.17, 0.102, -0.02], [1.4, 0.152, 0.078, -0.035], [1.44, 0.078, 0.062, -0.05], [1.47, 0.052, 0.052, -0.045],
];

type Punto = readonly number[];
const { hombro, codo, muneca, nudillo, punta } = CUERPO;
/** Brazos, cabeza y melena: extremo a, extremo b, radio. */
const CAPSULAS: [Punto, Punto, number][] = [
  ...(['izq', 'der'] as const).flatMap((s): [Punto, Punto, number][] => [
    [hombro[s], codo[s], 0.052], [codo[s], muneca[s], 0.044], [muneca[s], nudillo[s], 0.036], [nudillo[s], punta[s], 0.022],
  ]),
  [[0, 1.6, -0.02], [0, 1.59, -0.075], 0.112],
  [[0, 1.5, -0.11], [0, 1.2, -0.135], 0.088],
];

/** Peldaño y pretiles como cajas simétricas en x: x mínima y máxima, altura, z mínima y máxima. */
const P = M.plataforma;
const CAJAS = [
  [0, P.peldanoMitad, 0, P.peldanoFondo, P.centroFondo],
  [0, P.bloqueInterior, P.centroAlto, P.centroFondo, P.centroFrente],
  [P.bloqueInterior, P.bloqueExterior, P.bloqueAlto, P.bloqueFondo, P.bloqueFrente],
];

type Variable<T> = THREE.VarNode<T, THREE.Node<T>>;

/** Saca el punto `x` del cuerpo y de la plataforma, y anota el roce si ha tocado algo. */
export function chocar(x: Variable<'vec3'>, roce: Variable<'float'>) {
  If(x.y.lessThan(1.47), () => {
    let forma: THREE.Node<'vec3'> = vec3(PERFIL[0][1], PERFIL[0][2], PERFIL[0][3]);
    for (let k = 1; k < PERFIL.length; k++) {
      const [y, rx, rz, cz] = PERFIL[k];
      const y0 = PERFIL[k - 1][0];
      forma = mix(forma, vec3(rx, rz, cz), x.y.sub(y0).div(y - y0).clamp(0, 1));
    }
    const f = forma.toVar();
    const a = f.x.add(0.008), b = f.y.add(0.008);
    const dx = x.x, dz = x.z.sub(f.z);
    const l = max(length(vec2(dx.div(a), dz.div(b))), 1e-4).toVar();
    If(l.lessThan(1), () => {
      x.assign(vec3(dx.div(l), x.y, dz.div(l).add(f.z)));
      roce.assign(0.35);
    });
  });

  for (const [p0, p1, radio] of CAPSULAS) {
    const eje = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const e0 = vec3(p0[0], p0[1], p0[2]);
    const e = vec3(eje[0], eje[1], eje[2]);
    const t = dot(x.sub(e0), e).div(eje[0] ** 2 + eje[1] ** 2 + eje[2] ** 2).clamp(0, 1);
    const h = x.sub(e0.add(e.mul(t))).toVar();
    const dist = max(length(h), 1e-5).toVar();
    If(dist.lessThan(radio), () => {
      x.addAssign(h.div(dist).mul(float(radio).sub(dist)));
      roce.assign(0.35);
    });
  }

  const piel = 0.008; // separación para que tela y piedra no se mezclen al dibujar
  for (const [x0, x1, alto, z0, z1] of CAJAS) {
    // Distancia hacia fuera de cada cara; la de arriba es la salida normal
    const ax = abs(x.x);
    const arriba = float(alto + piel).sub(x.y).toVar();
    const lado = float(x1 + piel).sub(ax).toVar();
    const dentro = x0 > 0 ? ax.sub(x0 - piel).toVar() : float(1e3);
    const delante = float(z1 + piel).sub(x.z).toVar();
    const detras = x.z.sub(z0 - piel).toVar();
    const menor = min(min(min(arriba, lado), min(delante, detras)), dentro).toVar();
    If(menor.greaterThan(0), () => {
      If(menor.equal(arriba), () => { x.y.addAssign(arriba); })
        .ElseIf(menor.equal(delante), () => { x.z.addAssign(delante); })
        .ElseIf(menor.equal(detras), () => { x.z.subAssign(detras); })
        .ElseIf(menor.equal(lado), () => { x.x.addAssign(sign(x.x).mul(lado)); })
        .Else(() => { x.x.subAssign(sign(x.x).mul(dentro)); });
      roce.assign(0.5);
    });
  }
}
