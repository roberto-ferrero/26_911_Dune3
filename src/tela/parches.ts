import * as THREE from 'three/webgpu';
import { azar } from '../escena/azar';

/** Tira de tela en reposo: una rejilla nu × nv con la primera fila sujeta. */
export interface Parche {
  nu: number; // a lo largo
  nv: number; // a lo ancho
  largo: number;
  ancho: number;
  /** Posición inicial de cada partícula; la fila i = 0 es la sujeta. */
  posicion(i: number, j: number): THREE.Vector3;
}

const NU = 96;
const NV = 24;

/**
 * Tira cosida al antebrazo. La sujeción es mucho más estrecha que la tela, así
 * que la primera fila va plisada en zigzag, como los haces de la referencia.
 */
export function tiraDeBrazo(desde: THREE.Vector3, hasta: THREE.Vector3, salida: THREE.Vector3, largo: number, ancho: number, semilla = 1): Parche {
  const rnd = azar(semilla);
  const pliegue = 0.012 + rnd() * 0.006;
  const eje = hasta.clone().sub(desde);
  const u = salida.clone().normalize();
  const normal = new THREE.Vector3().crossVectors(eje, u).normalize();
  const base = eje.length();
  return {
    nu: NU, nv: NV, largo, ancho,
    posicion(i, j) {
      const s = i / (NU - 1);
      const t = j / (NV - 1);
      // Se abre poco a poco desde la sujeción
      const apertura = base + (ancho * 0.7 - base) * Math.min(1, s * 1.6);
      return desde.clone()
        .addScaledVector(eje, 0.5)
        .addScaledVector(eje, ((t - 0.5) * apertura) / base)
        .addScaledVector(u, s * largo * 0.97)
        .addScaledVector(normal, (j % 2 ? 1 : -1) * pliegue * (1 - s) + Math.sin(s * 9 + semilla) * 0.03 * s);
    },
  };
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** La tira de la fase 2, sobre el antebrazo izquierdo. */
export const unaTira = (): Parche[] => [tiraDeBrazo(v(0.56, 1.435, 0.085), v(0.68, 1.45, 0.125), v(0.35, 1, -0.05), 1.7, 0.55, 1)];

/** Dieciséis tiras: tantas partículas como tendrá el vestuario completo. */
export function pruebaDeCarga(): Parche[] {
  const lista: Parche[] = [];
  for (let k = 0; k < 16; k++) {
    const s = k % 2 ? -1 : 1;
    const a = 0.2 + Math.floor(k / 2) * 0.062;
    const y = s > 0 ? 1.435 : 1.455;
    const z = 0.02 + a * 0.1;
    lista.push(tiraDeBrazo(v(s * a, y, z), v(s * (a + 0.055), y, z + 0.01), v(s * (0.1 + a * 0.5), 1, -0.1 - (k % 3) * 0.1), 1.2 + (k % 5) * 0.14, 0.4 + (k % 3) * 0.08, k + 1));
  }
  return lista;
}
