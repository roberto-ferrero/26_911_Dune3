import * as THREE from 'three/webgpu';
import { attribute, float, mix, mx_noise_float, positionGeometry, vec3 } from 'three/tsl';
import url from './androide.bin?url';
import { leerComprimido } from '../recursos';
import type { Pose } from './pose';

/** Cabeza y cuello del androide, generados con herramientas/figura/androide.py. */
async function cargar() {
  const b = await leerComprimido(url);
  const largo = new DataView(b).getUint32(0, true);
  const cab = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, largo))) as { lo: number[]; hi: number[]; partes: Record<string, [desde: number, cuantos: number, porVertice: number]> };
  const cuerpo = new Uint8Array(b, 4 + largo);
  /** Deshace las diferencias entre vértices seguidos. */
  const parte = (nombre: string) => {
    const [desde, n, k] = cab.partes[nombre], x = new Int32Array(n), vertices = n / k;
    for (let c = 0, i = desde; c < k; c++) {
      for (let v = 0, suma = 0; v < vertices; v++, i++) {
        const d = cuerpo[i] | (cuerpo[i + n] << 8) | (cuerpo[i + n * 2] << 16);
        suma += d & 1 ? -(d + 1) / 2 : d / 2;
        x[v * k + c] = suma;
      }
    }
    return x;
  };
  const posicion = (nombre: string) => new THREE.BufferAttribute(Float32Array.from(parte(nombre), (x, i) => cab.lo[i % 3] + (x / 65535) * (cab.hi[i % 3] - cab.lo[i % 3])), 3);
  const normal = (nombre: string) => new THREE.BufferAttribute(Float32Array.from(parte(nombre), (x) => x / 2047), 3);
  const malla = (nombre: string) => {
    const g = new THREE.BufferGeometry();
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(parte(`${nombre}Idx`)), 1));
    g.setAttribute('position', posicion(`${nombre}Pos`));
    g.setAttribute('normal', normal(`${nombre}Normal`));
    g.setAttribute('acabado', new THREE.BufferAttribute(Uint8Array.from(parte(`${nombre}Acabado`)), 4, true));
    return g;
  };
  const cuello = malla('cuello');
  cuello.setAttribute('relajada', posicion('cuelloRelajada'));
  cuello.setAttribute('relajadaNormal', normal('cuelloRelajadaNormal'));
  cuello.setAttribute('hueso', new THREE.BufferAttribute(Uint32Array.from(parte('cuelloHueso')), 4));
  cuello.setAttribute('peso', new THREE.BufferAttribute(Uint8Array.from(parte('cuelloPeso')), 4, true));
  return { coraza: malla('coraza'), cuello, tapada: parte('tapada') };
}

/** Plástico blanco satinado y metal gris, según lo que diga cada punto. */
function materialPiezas() {
  const m = new THREE.MeshPhysicalNodeMaterial({ clearcoatRoughness: 0.22 });
  const a = attribute<'vec4'>('acabado', 'vec4'); // metal, tono, hueco y cuánto se abre al exterior
  const p = positionGeometry;
  // Ni el plástico inyectado ni el metal cepillado brillan igual en toda la pieza
  const aguas = mx_noise_float(p.mul(38)).mul(0.6).add(mx_noise_float(p.mul(160)).mul(0.4));
  const blanco = mix(vec3(0.36, 0.355, 0.35), vec3(0.61, 0.605, 0.595), a.y);
  const metal = vec3(0.72, 0.77, 0.84).mul(a.y);
  m.colorNode = mix(blanco, metal, a.x).mul(a.z.mul(0.9).oneMinus()).mul(a.w.mul(0.35).add(0.65));
  m.metalnessNode = a.x.mul(0.72);
  m.roughnessNode = mix(float(0.36), float(0.4), a.x).add(aguas.mul(0.05)).add(a.z.mul(0.3));
  m.clearcoatNode = a.x.oneMinus().mul(a.z.oneMinus()).mul(0.4).mul(a.w);
  m.specularIntensityNode = a.w.mul(a.z.oneMinus());
  m.aoNode = a.w;
  return m;
}

/** La coraza va fija a la cabeza; las piezas del cuello se doblan con él. */
export async function crearAndroide(pose: Pose) {
  const { coraza, cuello, tapada } = await cargar();
  const cabeza = new THREE.Mesh(coraza, materialPiezas());
  cabeza.matrixAutoUpdate = false;
  const material = materialPiezas(), cuerpo = pose.nodos();
  material.positionNode = cuerpo.posicion;
  material.normalNode = THREE.TSL.transformNormalToView(THREE.TSL.normalize(cuerpo.normal));
  const collar = new THREE.Mesh(cuello, material);
  const grupo = new THREE.Group();
  grupo.name = 'androide';
  for (const m of [cabeza, collar]) {
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    grupo.add(m);
  }
  return {
    grupo,
    /** Vértices de la piel que quedan bajo la coraza. */
    tapada,
    actualizar() {
      cabeza.matrix.copy(pose.desdeAlzada[pose.hueso('head')]);
      cabeza.matrixWorldNeedsUpdate = true;
    },
  };
}
