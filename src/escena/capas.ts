import type * as THREE from 'three/webgpu';

/** Capas de dibujo. El fondo se puede dibujar aparte para desenfocarlo. */
export const CERCA = 0;
export const FONDO = 1;

export function alFondo<T extends THREE.Object3D>(raiz: T): T {
  raiz.traverse((o) => o.layers.set(FONDO));
  return raiz;
}
