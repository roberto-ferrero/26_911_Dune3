import * as THREE from 'three/webgpu';
import url from './figura.bin?url';
import { leerRecurso } from '../recursos';
import type { Esqueleto } from './pose';

/** Mallas de la mujer, generadas en Blender con herramientas/figura. */
export interface Figura {
  piel: THREE.BufferGeometry;
  vestido: THREE.BufferGeometry;
  pelo: THREE.BufferGeometry;
  esqueleto: Esqueleto;
}

/** Puntos del cuerpo con los brazos alzados, en metros. Salen de puntos.json. */
export const CUERPO = {
  hombro: { izq: [0.163, 1.371, -0.029], der: [-0.163, 1.371, -0.029] },
  codo: { izq: [0.412, 1.354, 0.014], der: [-0.415, 1.371, -0.003] },
  muneca: { izq: [0.6285, 1.3788, 0.0807], der: [-0.6283, 1.4337, 0.0474] },
  nudillo: { izq: [0.7155, 1.3988, 0.1093], der: [-0.7095, 1.4754, 0.0689] },
  punta: { izq: [0.741, 1.4655, 0.1388], der: [-0.7198, 1.5478, 0.0937] },
  ojo: { izq: [0.0294, 1.6168, 0.0039], der: [-0.0294, 1.6168, 0.0039] },
  mirada: [0, 0.366, 0.93],
} as const;

async function descomprimir(): Promise<ArrayBuffer> {
  const datos = await leerRecurso(url);
  // Algunos servidores entregan el gzip ya descomprimido
  if (datos[0] !== 0x1f || datos[1] !== 0x8b) return datos.buffer;
  return new Response(new Blob([datos]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

export async function cargarFigura(): Promise<Figura> {
  const b = await descomprimir();
  const largo = new DataView(b).getUint32(0, true);
  const cab = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, largo))) as {
    lo: number[]; hi: number[]; hebras: number; nudos: number; esqueleto: Esqueleto; partes: [string, 'u1' | 'u2' | 'u4', number, number][];
  };
  const parte = (nombre: string) => {
    const [, tipo, desde, n] = cab.partes.find((p) => p[0] === nombre)!;
    const Tipo = { u1: Uint8Array, u2: Uint16Array, u4: Uint32Array }[tipo];
    return new Tipo(b, 4 + largo + desde, n);
  };
  const posiciones = (nombre: string) => {
    const q = parte(nombre);
    return Float32Array.from(q, (x, i) => cab.lo[i % 3] + (x / 65535) * (cab.hi[i % 3] - cab.lo[i % 3]));
  };
  /** Una malla con sus dos poses: `position` es la de brazos alzados. */
  const malla = (nombre: string) => {
    const g = new THREE.BufferGeometry();
    g.setIndex(new THREE.BufferAttribute(parte(`${nombre}Idx`), 1));
    g.setAttribute('position', new THREE.BufferAttribute(posiciones(`${nombre}Relajada`), 3));
    g.computeVertexNormals();
    g.setAttribute('relajada', g.attributes.position);
    g.setAttribute('relajadaNormal', g.attributes.normal);
    g.deleteAttribute('normal');
    g.setAttribute('position', new THREE.BufferAttribute(posiciones(`${nombre}Pos`), 3));
    g.computeVertexNormals();
    g.setAttribute('hueso', new THREE.BufferAttribute(Uint32Array.from(parte(`${nombre}Hueso`)), 4));
    g.setAttribute('peso', new THREE.BufferAttribute(parte(`${nombre}Peso`), 4, true));
    return g;
  };
  const piel = malla('piel');
  piel.setAttribute('zonas', new THREE.BufferAttribute(parte('pielAt'), 4, true));
  return { piel, vestido: malla('vestido'), esqueleto: cab.esqueleto, pelo: cintas(posiciones('peloPos'), parte('peloLuz'), parte('peloMechon'), cab.hebras, cab.nudos) };
}

/** Cada hebra es una cinta de dos vértices por nudo; el sombreador la gira hacia la cámara. */
function cintas(p: Float32Array, luz: ArrayLike<number>, mechon: ArrayLike<number>, hebras: number, nudos: number) {
  const n = hebras * nudos * 2;
  const pos = new Float32Array(n * 3), tan = new Float32Array(n * 3), dato = new Float32Array(n * 4);
  const idx = new Uint32Array(hebras * (nudos - 1) * 6);
  let k = 0;
  for (let h = 0; h < hebras; h++) {
    const propio = Math.abs(Math.sin(h * 78.233 + 1.7) * 43758.5453) % 1;
    const azar = propio * 0.45 + (mechon[h] / 255) * 0.55;
    for (let i = 0; i < nudos; i++) {
      const a = (h * nudos + Math.max(0, i - 1)) * 3, c = (h * nudos + Math.min(nudos - 1, i + 1)) * 3, o = (h * nudos + i) * 3;
      const t = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
      const l = Math.hypot(...t) || 1;
      for (let s = 0; s < 2; s++) {
        const v = (h * nudos + i) * 2 + s;
        pos.set([p[o], p[o + 1], p[o + 2]], v * 3);
        tan.set([t[0] / l, t[1] / l, t[2] / l], v * 3);
        dato.set([s * 2 - 1, i / (nudos - 1), azar, luz[h * nudos + i] / 255], v * 4);
      }
      if (i < nudos - 1) {
        const v = (h * nudos + i) * 2;
        idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], k);
        k += 6;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('tangente', new THREE.BufferAttribute(tan, 3));
  g.setAttribute('hebra', new THREE.BufferAttribute(dato, 4)); // lado, avance, azar, luz que le llega
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
