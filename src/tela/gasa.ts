import * as THREE from 'three/webgpu';
import {
  Fn, cameraPosition, cameraViewMatrix, dot, faceDirection, float, max, normalize, positionWorld, pow, uniform, varying, vec3, vertexIndex,
} from 'three/tsl';
import { normalDe, type SimuladorTela } from './simulador';

/** Gasa translúcida: más opaca de canto y encendida cuando el sol la atraviesa. */
export function crearGasa(sim: SimuladorTela) {
  const haciaSol = uniform(new THREE.Vector3(0, 1, 0));
  const m = new THREE.MeshStandardNodeMaterial({
    roughness: 0.72, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
  });
  const pos = sim.actual;
  m.positionNode = pos.element(vertexIndex).xyz;
  const n = varying(Fn(() => normalDe(pos, sim.info.element(vertexIndex), vertexIndex))());
  const normal = normalize(n).mul(faceDirection).toVar();
  m.normalNode = normalize(normal.transformDirection(cameraViewMatrix));

  const vista = normalize(cameraPosition.sub(positionWorld));
  const canto = max(dot(normal, vista).abs(), 0.12);
  // Un velo de opacidad a visto en ángulo: 1 - (1 - a)^(1 / cos)
  m.opacityNode = float(1).sub(pow(float(1 - 0.2), float(1).div(canto))).clamp(0, 0.97);
  m.colorNode = vec3(0.96, 0.955, 0.94);
  const detras = max(dot(normal, haciaSol).negate(), 0);
  m.emissiveNode = vec3(1, 0.93, 0.8).mul(detras.mul(0.55).add(0.1));
  return { material: m, haciaSol };
}
