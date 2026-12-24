import { If, abs, dot, float, length, max, min, mix, sign, smoothstep, vec2, vec3 } from 'three/tsl';
import type * as THREE from 'three/webgpu';
import { M } from '../escena/medidas';
import { PERFIL_VESTIDO } from '../escena/mujer';

/** Brazos, cabeza y melena: extremo a, extremo b, radio. */
const CAPSULAS: [number[], number[], number][] = [
  [[0.17, 1.4, 0], [0.46, 1.38, 0.05], 0.05],
  [[0.46, 1.38, 0.05], [0.7, 1.41, 0.13], 0.042],
  [[0.7, 1.41, 0.13], [0.84, 1.455, 0.175], 0.032],
  [[-0.17, 1.4, 0], [-0.46, 1.4, 0.03], 0.05],
  [[-0.46, 1.4, 0.03], [-0.69, 1.47, 0.09], 0.042],
  [[-0.69, 1.47, 0.09], [-0.82, 1.55, 0.125], 0.032],
  [[0, 1.56, 0], [0, 1.64, 0.01], 0.125],
  [[0, 1.56, -0.08], [0, 1.28, -0.125], 0.085],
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
  // Vestido: a cada altura es una elipse, con el mismo perfil con que se dibuja
  If(x.y.lessThan(1.47).and(x.y.greaterThan(0)), () => {
    let radio: THREE.Node<'float'> = float(PERFIL_VESTIDO[0][0]);
    for (let k = 1; k < PERFIL_VESTIDO.length; k++) {
      const [r, y] = PERFIL_VESTIDO[k];
      const y0 = PERFIL_VESTIDO[k - 1][1];
      radio = mix(radio, float(r), x.y.sub(y0).div(y - y0).clamp(0, 1));
    }
    const limite = radio.mul(max(float(1).sub(x.y), 0).mul(0.09).add(1)).add(0.008).toVar();
    const fondo = mix(float(0.8), float(0.66), smoothstep(0.99, 1.04, x.y));
    const l = max(length(vec2(x.x, x.z.div(fondo))), 1e-4).toVar();
    If(l.lessThan(limite), () => {
      const k = limite.div(l);
      x.assign(vec3(x.x.mul(k), x.y, x.z.mul(k)));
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
