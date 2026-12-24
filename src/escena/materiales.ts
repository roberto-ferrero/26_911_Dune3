import * as THREE from 'three/webgpu';
import { abs, color, float, fract, mix, mx_noise_float, positionLocal, smoothstep, vec3 } from 'three/tsl';

const piedra = (hex: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardNodeMaterial({ color: hex, roughness: 0.95, metalness: 0, envMapIntensity: 0.6, ...extra });

function anillosConcavidad() {
  // positionLocal.xy tiene su origen en el eje de los anillos.
  const m = piedra(0xffffff, { side: THREE.DoubleSide, envMapIntensity: 0.3 });
  const r = positionLocal.xy.length();
  const banda = abs(fract(r.mul(1.15)).sub(0.5)).mul(2);
  const surco = smoothstep(0.78, 0.97, banda);
  const grano = mx_noise_float(vec3(positionLocal.xy.mul(3), positionLocal.z.mul(9))).mul(0.5).add(0.5);
  m.colorNode = mix(color(0x43352c), color(0x2a201b), surco).mul(float(0.82).add(grano.mul(0.36)));
  return m;
}

export const mat = {
  piedraClara: piedra(0xdcc69c),
  piedraMedia: piedra(0xc4a97d),
  losa: piedra(0xcbb48c),
  losaOscura: piedra(0x9c8160),
  suelo: piedra(0xc2a272),
  ranura: piedra(0x120c09, { side: THREE.DoubleSide }),
  marcoRanura: piedra(0x453830),
  concavidad: anillosConcavidad(),
  piel: piedra(0xb98a6c, { roughness: 0.7 }),
  pelo: piedra(0x1c1512, { roughness: 0.6 }),
  vestido: piedra(0xf4f1ec, { roughness: 0.75, side: THREE.DoubleSide }),
  gasa: new THREE.MeshStandardNodeMaterial({
    color: 0xf7f6f4,
    roughness: 0.8,
    transparent: true,
    opacity: 0.6,
    emissive: 0xf7f1e6,
    emissiveIntensity: 0.18,
    depthWrite: false,
    side: THREE.DoubleSide,
  }),
  persona: piedra(0xffffff),
};
