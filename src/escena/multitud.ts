import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { M, semianchoPlaza } from './medidas';
import { mat } from './materiales';
import { azar } from './azar';

/** A partir de aquí cada persona es un simple triedro: en pantalla no llega a 10 px. */
const LEJOS = 420;
const PALETA = [0xb87440, 0xc98a4e, 0xa9602f, 0xd3a266, 0x9a6a44, 0xd9b98a].map((h) => new THREE.Color(h));

/** Personas esquemáticas en bloques separados por pasillos. */
export function crearMultitud(densidad = 1) {
  const cuerpo = new THREE.CylinderGeometry(0.22, 0.36, 1.4, 5, 1, true).translate(0, 0.725, 0);
  const cabeza = new THREE.OctahedronGeometry(0.21).translate(0, 1.55, 0);
  const cercana = mergeGeometries([cuerpo.toNonIndexed(), cabeza])!;
  const lejana = new THREE.ConeGeometry(0.42, 1.75, 3, 1, true).translate(0, 0.875, 0);

  const rnd = azar(3);
  const p = M.plaza;
  const cerca: number[] = [];
  const lejos: number[] = [];
  const fin = p.contorno[p.contorno.length - 1][0] - 20;
  for (let z = p.inicioZ; z < fin;) {
    // La separación crece con la distancia, donde ya no se distinguen individuos
    const paso = (1.35 + Math.max(0, z - LEJOS) * 0.0011) / Math.sqrt(densidad);
    z += paso;
    if (p.pasillosZ.some((c) => Math.abs(z - c) < p.pasilloAncho * 0.9)) continue;
    const ancho = semianchoPlaza(z) - 4;
    const lista = z < LEJOS ? cerca : lejos;
    for (let x = -ancho; x <= ancho; x += paso) {
      if (Math.abs(Math.abs(x) - p.pasilloX) < p.pasilloAncho / 2) continue;
      lista.push(x + (rnd() - 0.5) * 0.9, z + (rnd() - 0.5) * 0.9);
    }
  }

  const grupo = new THREE.Group();
  grupo.name = 'multitud';
  const mtx = new THREE.Matrix4();
  const col = new THREE.Color();
  for (const [geo, puntos, tono] of [[cercana, cerca, 1.2], [lejana, lejos, 0.95]] as const) {
    const n = puntos.length / 2;
    const malla = new THREE.InstancedMesh(geo, mat.persona, n);
    for (let i = 0; i < n; i++) {
      const z = puntos[i * 2 + 1];
      const e = 0.92 + rnd() * 0.16;
      const grosor = e * (1 + Math.max(0, z - LEJOS) * 0.0008); // compensa la menor densidad
      mtx.makeScale(grosor, e, grosor).setPosition(puntos[i * 2], p.y, z);
      malla.setMatrixAt(i, mtx);
      malla.setColorAt(i, col.copy(PALETA[(rnd() * PALETA.length) | 0]).multiplyScalar(tono * (0.85 + rnd() * 0.3)));
    }
    malla.frustumCulled = false;
    grupo.add(malla);
  }
  return { grupo, personas: (cerca.length + lejos.length) / 2 };
}
