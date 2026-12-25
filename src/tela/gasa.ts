import * as THREE from 'three/webgpu';
import {
  Fn, cameraPosition, cameraViewMatrix, dot, float, max, min, mix, mx_noise_float, normalize, positionWorld, pow, screenCoordinate, select, smoothstep, uniform, uv, varying,
  vec2, vec3, vertexIndex,
} from 'three/tsl';
import { materialRaso } from '../escena/mujer';
import { normalDe, type SimuladorTela } from './simulador';

/** Opacidad de una sola capa vista de frente. */
const VELO = 0.13;

function superficie(sim: SimuladorTela) {
  const pos = sim.actual;
  const n = varying(Fn(() => normalDe(pos, sim.info.element(vertexIndex), vertexIndex))());
  // La normal mira siempre a la cámara, sea cual sea la cara que se ve
  const u = normalize(n).toVar();
  return { posicion: pos.element(vertexIndex).xyz, normal: u.mul(select(dot(u, cameraPosition.sub(positionWorld)).lessThan(0), -1, 1)) };
}

/**
 * Organza: cada hilo dispersa la luz en todas direcciones, así que se ilumina por
 * las dos caras y brilla sobre todo a contraluz. Es más opaca de canto y en el borde.
 */
export function crearGasa(sim: SimuladorTela, luz: { haciaSol: THREE.Vector3 }) {
  const l = uniform(luz.haciaSol);
  const { posicion, normal } = superficie(sim);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  m.positionNode = posicion;
  const nrm = normal.toVar();
  const vista = normalize(cameraPosition.sub(positionWorld));

  const canto = max(dot(nrm, vista).abs(), 0.17);
  const q = uv();
  // Trama irregular: hilos más juntos a lo largo y arrugas muy finas
  const trama = mx_noise_float(vec2(q.x.mul(6), q.y.mul(70))).mul(0.1).add(mx_noise_float(q.mul(vec2(60, 40))).mul(0.03)).add(1);
  const orilla = min(min(q.y, q.y.oneMinus()).mul(0.6), q.x.oneMinus().mul(1.4)); // metros hasta el borde, aproximados
  const dobladillo = smoothstep(0.012, 0.007, orilla).mul(0.2);
  const capa = min(float(VELO).mul(trama).add(dobladillo), 0.9);
  // Un velo de opacidad a visto en ángulo: 1 - (1 - a)^(1 / cos)
  m.opacityNode = float(1).sub(pow(capa.oneMinus(), float(1).div(canto))).clamp(0, 0.96);

  const nl = dot(nrm, l);
  const directa = max(nl, 0).mul(0.75);
  const atraviesa = max(nl.negate(), 0).mul(0.85);
  const contraluz = pow(max(dot(vista.negate(), l), 0), 3).mul(0.45);
  const sol = vec3(1, 0.975, 0.935).mul(directa.add(atraviesa).add(contraluz).add(0.28).mul(1.55));
  const cielo = mix(vec3(0.24, 0.2, 0.16), vec3(0.3, 0.335, 0.39), nrm.y.mul(0.5).add(0.5));
  m.colorNode = sol.add(cielo).mul(0.95);
  // Deja pasar buena parte del sol: su sombra es una trama que el filtrado funde
  const r = screenCoordinate;
  m.maskShadowNode = r.x.mul(0.06711056).add(r.y.mul(0.00583715)).fract().mul(52.9829189).fract().lessThan(0.3);
  return m;
}

/** El raso opaco de la falda. */
export function crearRaso(sim: SimuladorTela, luz: { haciaSol: THREE.Vector3 }) {
  const { posicion, normal } = superficie(sim);
  const m = materialRaso(uniform(luz.haciaSol));
  m.positionNode = posicion;
  m.normalNode = normalize(normal.transformDirection(cameraViewMatrix));
  return m;
}
