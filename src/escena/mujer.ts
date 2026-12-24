import * as THREE from 'three/webgpu';
import { mat } from './materiales';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function miembro(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) {
  const d = b.clone().sub(a);
  const malla = new THREE.Mesh(new THREE.CapsuleGeometry(r, d.length(), 4, 12), m);
  malla.position.copy(a).addScaledVector(d, 0.5);
  malla.quaternion.setFromUnitVectors(v(0, 1, 0), d.normalize());
  malla.castShadow = malla.receiveShadow = true;
  return malla;
}

/** Radio del vestido a cada altura. También lo usa el choque de la tela. */
export const PERFIL_VESTIDO: [number, number][] = [
  [0.001, 1.47], [0.06, 1.46], [0.17, 1.41], [0.175, 1.3], [0.15, 1.18], [0.125, 1.06],
  [0.165, 0.94], [0.21, 0.8], [0.26, 0.5], [0.32, 0.2], [0.41, 0.01],
];

/** Maniquí de 1,72 m con los brazos extendidos. */
export function crearManiqui() {
  const g = new THREE.Group();
  g.name = 'maniqui';

  // Torso y falda por revolución, con pliegues
  const perfil = PERFIL_VESTIDO.map(([r, y]) => new THREE.Vector2(r, y));
  const curva = new THREE.SplineCurve(perfil).getPoints(60);
  const geo = new THREE.LatheGeometry(curva.reverse(), 96);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const ang = Math.atan2(pos.getZ(i), pos.getX(i));
    const pliegue = 1 + Math.max(0, 1 - y / 1.0) * 0.09 * Math.sin(ang * 13 + Math.sin(ang * 3) * 1.5);
    pos.setXYZ(i, pos.getX(i) * pliegue, y, pos.getZ(i) * pliegue * (y > 1 ? 0.66 : 0.8));
  }
  geo.computeVertexNormals();
  const vestido = new THREE.Mesh(geo, mat.vestido);
  vestido.castShadow = vestido.receiveShadow = true;
  g.add(vestido);

  g.add(miembro(v(0, 1.44, 0), v(0, 1.54, 0.01), 0.045, mat.piel));
  const cabeza = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 18), mat.piel);
  cabeza.scale.set(0.82, 1.16, 0.95);
  cabeza.position.set(0, 1.6, 0.025);
  cabeza.castShadow = true;
  g.add(cabeza);
  const pelo = new THREE.Mesh(new THREE.SphereGeometry(0.112, 24, 18), mat.pelo);
  pelo.scale.set(0.86, 1.08, 0.86);
  pelo.position.set(0, 1.608, -0.012);
  g.add(pelo, miembro(v(0, 1.56, -0.08), v(0, 1.28, -0.125), 0.075, mat.pelo));

  for (const [s, codo, muneca, mano] of [
    [1, v(0.46, 1.38, 0.05), v(0.7, 1.41, 0.13), v(0.82, 1.45, 0.17)],
    [-1, v(-0.46, 1.4, 0.03), v(-0.69, 1.47, 0.09), v(-0.8, 1.54, 0.12)],
  ] as [number, THREE.Vector3, THREE.Vector3, THREE.Vector3][]) {
    g.add(miembro(v(s * 0.17, 1.4, 0), codo, 0.042, mat.vestido));
    g.add(miembro(codo, muneca, 0.034, mat.vestido));
    g.add(miembro(muneca, mano, 0.024, mat.piel));
  }
  return g;
}

/** Cinta que sigue una curva; `giro` tuerce la tela a lo largo del recorrido. */
function cinta(puntos: THREE.Vector3[], ancho0: number, ancho1: number, giro: number, fase: number) {
  const curva = new THREE.CatmullRomCurve3(puntos);
  const nu = 60, nv = 14;
  const pos: number[] = [], idx: number[] = [];
  const lado = v(0, 0, 0), normal = v(0, 0, 0);
  for (let i = 0; i <= nu; i++) {
    const t = i / nu;
    const p = curva.getPointAt(t);
    const tan = curva.getTangentAt(t);
    lado.crossVectors(tan, v(0, 0, 1)).normalize();
    lado.applyAxisAngle(tan, giro * t + fase);
    normal.crossVectors(tan, lado);
    const ancho = ancho0 + (ancho1 - ancho0) * Math.pow(t, 0.8);
    for (let j = 0; j <= nv; j++) {
      const s = j / nv - 0.5;
      const onda = Math.sin(s * 11 + t * 6 + fase) * 0.045 * (0.3 + t);
      const q = p.clone().addScaledVector(lado, s * ancho).addScaledVector(normal, onda);
      pos.push(q.x, q.y, q.z);
      if (i < nu && j < nv) {
        const a = i * (nv + 1) + j;
        idx.push(a, a + 1, a + nv + 1, a + 1, a + nv + 2, a + nv + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const malla = new THREE.Mesh(geo, mat.gasa);
  malla.castShadow = true;
  return malla;
}

/** Telas quietas que marcan el volumen que ocuparán las simuladas. */
export function crearTelasProvisionales() {
  const g = new THREE.Group();
  g.name = 'telas';
  g.add(
    // Haz que sube desde el antebrazo izquierdo
    cinta([v(0.6, 1.4, 0.1), v(0.68, 1.75, 0.05), v(0.85, 2.2, 0), v(1.05, 2.8, -0.05)], 0.05, 0.4, 0.8, 0.2),
    cinta([v(0.66, 1.41, 0.1), v(0.75, 1.8, 0), v(1.0, 2.2, -0.05), v(1.42, 2.28, -0.1)], 0.05, 0.42, 1.2, 0.5),
    cinta([v(0.72, 1.42, 0.12), v(0.84, 1.75, 0.1), v(1.05, 2.05, 0.1), v(1.36, 2.1, 0.15)], 0.04, 0.25, 1.5, 1.2),
    // Lado derecho
    cinta([v(-0.55, 1.42, 0.02), v(-0.68, 1.75, -0.05), v(-0.95, 2.05, -0.1), v(-1.6, 2.4, -0.1)], 0.08, 0.38, 1.4, 0.3),
    cinta([v(-0.6, 1.42, 0), v(-0.85, 1.4, -0.1), v(-1.2, 1.55, -0.2), v(-1.66, 1.4, -0.2)], 0.1, 0.32, 1, 0),
    // Paños grandes
    cinta([v(-0.2, 1.25, -0.08), v(-0.6, 1.15, -0.2), v(-1.0, 0.95, -0.3), v(-1.32, 0.85, -0.3)], 0.15, 0.75, 0.3, 0),
    cinta([v(-0.35, 1.38, -0.05), v(-0.5, 0.95, -0.15), v(-0.62, 0.5, -0.15), v(-0.6, 0.08, -0.1)], 0.12, 0.28, 0.3, 0),
    cinta([v(0.35, 1.38, -0.03), v(0.45, 1.0, -0.12), v(0.52, 0.6, -0.15), v(0.58, 0.12, -0.1)], 0.35, 0.5, 0.2, 0.1),
    // Velo
    cinta([v(0, 1.45, 0.12), v(0, 1.72, 0.1), v(-0.05, 1.76, -0.08), v(-0.25, 1.5, -0.2), v(-0.5, 1.42, -0.2)], 0.34, 0.45, 0, 0),
  );
  return g;
}
