import * as THREE from 'three/webgpu';
import { attribute, float, mix, mx_noise_float, normalGeometry, normalize, output, positionGeometry, transformNormalToView, varying, vec3, vec4 } from 'three/tsl';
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

/**
 * Con suavizado de bordes, un píxel que solo pisa la orilla de un triángulo toma sus datos de fuera de él, y en las aristas
 * finas salen disparados: un brillo sin límite durante un fotograma. Así se leen siempre dentro.
 */
const dentro = <T extends 'vec3' | 'vec4'>(dato: THREE.Node<T>) =>
  varying(dato).setInterpolation(THREE.InterpolationSamplingType.PERSPECTIVE, THREE.InterpolationSamplingMode.CENTROID) as unknown as THREE.Node<T>;

/** Plástico blanco satinado y metal gris, según lo que diga cada punto. */
function materialPiezas(normal: THREE.Node<'vec3'>) {
  const m = new THREE.MeshPhysicalNodeMaterial({ clearcoatRoughness: 0.22 });
  const a = dentro(attribute<'vec4'>('acabado', 'vec4')).clamp(0, 1); // metal, tono, hueco y cuánto se abre al exterior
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
  m.normalNode = transformNormalToView(normalize(dentro(normal)));
  // Ningún reflejo pasa de aquí: por encima, el halo de la cámara lo convertiría en un destello
  m.outputNode = vec4(output.rgb.clamp(0, 1.5), output.a);
  return m;
}

/**
 * Lleva un punto a la superficie de la coraza, vista desde el centro de la cabeza. Todo, en la pose alzada.
 * Basta el vértice más cercano a esa dirección: están a menos de dos milímetros unos de otros.
 */
function asentarEn(coraza: THREE.BufferGeometry) {
  const CENTRO = new THREE.Vector3(0, 1.605, -0.055), SEPARA = 0.0015;
  const p = coraza.attributes.position.array, q = new THREE.Vector3();
  return (punto: THREE.Vector3) => {
    // De lado a lado abarca algo menos que sobre el pelo: las puntas quedan encima de los discos
    const hacia = punto.clone().sub(CENTRO), giro = -0.1 * Math.atan2(hacia.x, hacia.y);
    hacia.set(hacia.x * Math.cos(giro) + hacia.y * Math.sin(giro), hacia.y * Math.cos(giro) - hacia.x * Math.sin(giro), hacia.z).normalize();
    let mejor = -1, radio = 0;
    for (let i = 0; i < p.length; i += 3) {
      const largo = q.set(p[i], p[i + 1], p[i + 2]).sub(CENTRO).length(), c = q.dot(hacia) / largo;
      if (c > mejor) { mejor = c; radio = largo; }
    }
    return hacia.multiplyScalar(radio + SEPARA).add(CENTRO);
  };
}

/** La coraza va fija a la cabeza; las piezas del cuello se doblan con él. */
export async function crearAndroide(pose: Pose) {
  const { coraza, cuello, tapada } = await cargar();
  const cabeza = new THREE.Mesh(coraza, materialPiezas(normalGeometry));
  cabeza.matrixAutoUpdate = false;
  const cuerpo = pose.nodos(), material = materialPiezas(cuerpo.normal);
  material.positionNode = cuerpo.posicion;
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
    asentar: asentarEn(coraza),
    actualizar() {
      cabeza.matrix.copy(pose.desdeAlzada[pose.hueso('head')]);
      cabeza.matrixWorldNeedsUpdate = true;
    },
  };
}
