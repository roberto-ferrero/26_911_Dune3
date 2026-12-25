import * as THREE from 'three/webgpu';
import url from './figura.bin?url';
import { leerRecurso } from '../recursos';
import type { Esqueleto } from './pose';

/** Mallas de la mujer, generadas en Blender con herramientas/figura. */
export interface Figura {
  piel: THREE.BufferGeometry;
  vestido: THREE.BufferGeometry;
  pelo: THREE.BufferGeometry;
  /** Guías de la melena, en la pose alzada: `cuantas` × `nudos` puntos. */
  guias: { puntos: Float32Array; cuantas: number; nudos: number };
  /** Pestañas y cejas. */
  vello: THREE.BufferGeometry;
  ojos: { radio: number; centro: THREE.Vector3; mira: THREE.Vector3 }[];
  esqueleto: Esqueleto;
}

/** Puntos del cuerpo con los brazos alzados, en metros. Salen de puntos.json. */
export const CUERPO = {
  hombro: { izq: [0.162, 1.369, -0.029], der: [-0.162, 1.369, -0.029] },
  codo: { izq: [0.411, 1.352, 0.014], der: [-0.414, 1.369, -0.003] },
  muneca: { izq: [0.6276, 1.3768, 0.0806], der: [-0.6274, 1.4316, 0.0473] },
  nudillo: { izq: [0.7145, 1.3968, 0.1092], der: [-0.7084, 1.4732, 0.0688] },
  punta: { izq: [0.74, 1.463, 0.139], der: [-0.719, 1.545, 0.094] },
} as const;

async function descomprimir(): Promise<ArrayBuffer> {
  const datos = await leerRecurso(url);
  // Algunos servidores entregan el gzip ya descomprimido
  if (datos[0] !== 0x1f || datos[1] !== 0x8b) return datos.buffer;
  return new Response(new Blob([datos]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/** `melena` es la parte del pelo que se dibuja, de 0 a 1. */
export async function cargarFigura(melena = 1): Promise<Figura> {
  const b = await descomprimir();
  const largo = new DataView(b).getUint32(0, true);
  const cab = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, largo))) as {
    lo: number[]; hi: number[]; hebras: number; nudos: number; gestos: number; vello: [number, number]; esqueleto: Esqueleto;
    ojos: Record<'radio', Record<'L' | 'R', number>> & Record<'pos' | 'mira', Record<'L' | 'R', number[]>>;
    partes: [string, 'u1' | 'u2' | 'u4' | 'i2', number, number][];
  };
  const parte = (nombre: string) => {
    const [, tipo, desde, n] = cab.partes.find((p) => p[0] === nombre)!;
    const Tipo = { u1: Uint8Array, u2: Uint16Array, u4: Uint32Array, i2: Int16Array }[tipo];
    return new Tipo(b, 4 + largo + desde, n);
  };
  const posiciones = (nombre: string) => {
    const q = parte(nombre);
    return Float32Array.from(q, (x, i) => cab.lo[i % 3] + (x / 65535) * (cab.hi[i % 3] - cab.lo[i % 3]));
  };
  /** Desplazamientos pequeños, como los de un gesto de la cara. */
  const gesto = (nombre: string) => Float32Array.from(parte(nombre), (x) => (x / 32767) * cab.gestos);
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
  // Lo demás va en un solo búfer: hay un límite de ocho por malla
  const n = piel.attributes.position.count, junto = new Float32Array(n * 13);
  const { relajada, relajadaNormal } = piel.attributes, parpado = gesto('pielParpado'), boca = gesto('pielBoca'), cielo = parte('pielCielo');
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      junto[i * 13 + c] = relajada.array[i * 3 + c];
      junto[i * 13 + 3 + c] = relajadaNormal.array[i * 3 + c];
      junto[i * 13 + 6 + c] = parpado[i * 3 + c];
      junto[i * 13 + 9 + c] = boca[i * 3 + c];
    }
    junto[i * 13 + 12] = cielo[i] / 255;
  }
  const bufer = new THREE.InterleavedBuffer(junto, 13);
  [['relajada', 3, 0], ['relajadaNormal', 3, 3], ['parpado', 3, 6], ['boca', 3, 9], ['cielo', 1, 12]].forEach(([nombre, tam, desde]) => {
    piel.setAttribute(nombre as string, new THREE.InterleavedBufferAttribute(bufer, tam as number, desde as number));
  });

  const { hebras, nudos, vello: [pelillos, nudosVello] } = cab;
  const luz = parte('peloLuz'), mechon = parte('peloMechon'), fina = parte('peloFina'), guia = parte('peloGuia'), grueso = parte('velloGrueso');
  const cuantas = Math.round(hebras * melena); // vienen barajadas
  // Entre nudo y nudo la hebra se dibuja en curva; con calidad baja, en línea recta
  const trozos = melena < 0.5 ? 1 : 2, puntos = (nudos - 1) * trozos + 1;
  const pelo = cintas(enCurva(posiciones('peloPos'), cuantas, nudos, trozos), cuantas, puntos, (h, i) => {
    const propio = Math.abs(Math.sin(h * 78.233 + 1.7) * 43758.5453) % 1;
    const n = h * nudos + Math.floor(i / trozos), f = (i % trozos) / trozos;
    return [propio * 0.45 + (mechon[h] / 255) * 0.55, (f ? luz[n] * (1 - f) + luz[n + 1] * f : luz[n]) / 255];
  });
  // La pelusa del nacimiento va fija a la raíz de su guía. Con menos hebras, cada una se dibuja algo más gruesa
  const cuerpo = new Float32Array(cuantas * puntos * 2 * 2);
  for (let h = 0; h < cuantas; h++) for (let i = 0; i < puntos * 2; i++) cuerpo.set([guia[h] * nudos + (fina[h] ? 1 : (i >> 1) / trozos), (fina[h] ? 0.45 : 1) / Math.sqrt(melena)], (h * puntos * 2 + i) * 2);
  pelo.setAttribute('guia', new THREE.BufferAttribute(cuerpo, 2));

  const vello = cintas(posiciones('velloPos'), pelillos, nudosVello, (h) => [grueso[h] / 255, 1]);
  const cierre = gesto('velloParpado'), doble = new Float32Array(pelillos * nudosVello * 6);
  for (let i = 0; i < pelillos * nudosVello; i++) for (const s of [0, 3]) doble.set(cierre.subarray(i * 3, i * 3 + 3), i * 6 + s);
  vello.setAttribute('parpado', new THREE.BufferAttribute(doble, 3));

  return {
    piel, vestido: malla('vestido'), esqueleto: cab.esqueleto, pelo, vello,
    guias: { puntos: posiciones('guiaPos'), cuantas: parte('guiaPos').length / 3 / nudos, nudos },
    ojos: (['L', 'R'] as const).map((l) => ({ radio: cab.ojos.radio[l], centro: new THREE.Vector3(...cab.ojos.pos[l]), mira: new THREE.Vector3(...cab.ojos.mira[l]).normalize() })),
  };
}

/** Añade puntos entre los nudos de cada hebra, sobre la curva que pasa por ellos (Catmull-Rom). */
function enCurva(p: Float32Array, hebras: number, nudos: number, trozos: number) {
  if (trozos === 1) return p;
  const puntos = (nudos - 1) * trozos + 1, sale = new Float32Array(hebras * puntos * 3);
  for (let h = 0; h < hebras; h++) {
    for (let i = 0; i < puntos; i++) {
      const n = Math.floor(i / trozos), f = (i % trozos) / trozos;
      const [a, b, c, d] = [n - 1, n, n + 1, n + 2].map((k) => (h * nudos + Math.min(nudos - 1, Math.max(0, k))) * 3);
      for (let e = 0; e < 3; e++) {
        const [pa, pb, pc, pd] = [p[a + e], p[b + e], p[c + e], p[d + e]];
        sale[(h * puntos + i) * 3 + e] = pb + 0.5 * f * (pc - pa + f * (2 * pa - 5 * pb + 4 * pc - pd + f * (3 * (pb - pc) + pd - pa)));
      }
    }
  }
  return sale;
}

/** Cada hebra es una cinta de dos vértices por nudo; el sombreador la gira hacia la cámara. `dar` devuelve el azar y la luz de un nudo. */
function cintas(p: Float32Array, hebras: number, nudos: number, dar: (hebra: number, nudo: number) => [number, number]) {
  const n = hebras * nudos * 2;
  const pos = new Float32Array(n * 3), tan = new Float32Array(n * 3), dato = new Float32Array(n * 4);
  const idx = new Uint32Array(hebras * (nudos - 1) * 6);
  let k = 0;
  for (let h = 0; h < hebras; h++) {
    for (let i = 0; i < nudos; i++) {
      const [azar, luz] = dar(h, i);
      const a = (h * nudos + Math.max(0, i - 1)) * 3, c = (h * nudos + Math.min(nudos - 1, i + 1)) * 3, o = (h * nudos + i) * 3;
      const t = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
      const l = Math.hypot(...t) || 1;
      for (let s = 0; s < 2; s++) {
        const v = (h * nudos + i) * 2 + s;
        pos.set([p[o], p[o + 1], p[o + 2]], v * 3);
        tan.set([t[0] / l, t[1] / l, t[2] / l], v * 3);
        dato.set([s * 2 - 1, i / (nudos - 1), azar, luz], v * 4);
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
