import * as THREE from 'three/webgpu';
import { color, mix, normalWorldGeometry, smoothstep } from 'three/tsl';

export interface Sol { azimut: number; elevacion: number }

/** Azimut 0 = desde el fondo de la plaza; negativo = desde la derecha de la mujer. */
export const SOL_INICIAL: Sol = { azimut: -56, elevacion: 44 };

export function crearLuz(escena: THREE.Scene) {
  const bruma = 0xe9d3a6;
  const y = normalWorldGeometry.y;
  escena.backgroundNode = mix(color(bruma), color(0xc9c3ad), smoothstep(0.02, 0.6, y));
  escena.fog = new THREE.FogExp2(bruma, 0.00022);

  const sol = new THREE.DirectionalLight(0xffe6bd, 4.2);
  sol.castShadow = true;
  sol.shadow.mapSize.set(4096, 4096);
  const s = sol.shadow.camera;
  sol.shadow.bias = -0.0004;
  sol.target.position.set(0, 3, -2);
  escena.add(sol, sol.target, new THREE.HemisphereLight(0xf3e4c8, 0xa8835a, 1.15));

  let actual = SOL_INICIAL;
  let alcance = 0;
  /** Zona con sombra: nítida cerca de la mujer, amplia en los planos generales. */
  const ajustarSombras = (distancia: number) => {
    const nuevo = [15, 40, 130].find((r) => distancia < r * 2.8) ?? 130;
    if (nuevo === alcance) return;
    alcance = nuevo;
    s.left = s.bottom = -nuevo;
    s.right = s.top = nuevo;
    s.near = 1;
    s.far = nuevo * 6;
    s.updateProjectionMatrix();
    sol.shadow.normalBias = nuevo * 0.001;
    fijar(actual);
  };
  const fijar = (valor: Sol) => {
    actual = { ...valor };
    const { azimut, elevacion } = actual;
    const a = THREE.MathUtils.degToRad(azimut);
    const e = THREE.MathUtils.degToRad(elevacion);
    sol.position
      .set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))
      .multiplyScalar(alcance * 3)
      .add(sol.target.position);
  };
  ajustarSombras(0);
  /** Vector unitario hacia el sol. */
  const haciaSol = (v: THREE.Vector3) => v.copy(sol.position).sub(sol.target.position).normalize();
  return { fijar, ajustarSombras, haciaSol };
}
