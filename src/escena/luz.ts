import * as THREE from 'three/webgpu';
import { color, mix, normalWorldGeometry, normalize, positionLocal, smoothstep, vec3 } from 'three/tsl';

export interface Sol { azimut: number; elevacion: number }

/** Azimut 0 = desde el fondo de la plaza; negativo = desde la derecha de la mujer. */
export const SOL_INICIAL: Sol = { azimut: -56, elevacion: 44 };

/** Entorno sencillo para reflejos y luz ambiente: cielo claro, arena abajo y la concavidad oscura detrás. */
function crearEntorno(renderer: THREE.WebGPURenderer) {
  const escena = new THREE.Scene();
  const n = normalize(positionLocal);
  const cielo = mix(vec3(1.25, 1.02, 0.74), vec3(0.62, 0.78, 1.05), smoothstep(0.02, 0.55, n.y));
  const suelo = mix(vec3(0.62, 0.45, 0.27), vec3(0.34, 0.25, 0.16), smoothstep(0, -0.7, n.y));
  const abierto = mix(suelo, cielo, smoothstep(-0.03, 0.03, n.y));
  const pared = vec3(0.13, 0.1, 0.08);
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  m.colorNode = mix(abierto, pared, smoothstep(0.05, -0.35, n.z).mul(smoothstep(0.95, 0.6, n.y)).mul(0.85));
  escena.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m));
  const pmrem = new THREE.PMREMGenerator(renderer);
  return pmrem.fromScene(escena, 0.02).texture;
}

export function crearLuz(escena: THREE.Scene, renderer: THREE.WebGPURenderer) {
  const bruma = 0xe9d3a6;
  const y = normalWorldGeometry.y;
  escena.backgroundNode = mix(color(bruma), color(0xc9c3ad), smoothstep(0.02, 0.6, y));
  escena.fog = new THREE.FogExp2(bruma, 0.00022);

  const sol = new THREE.DirectionalLight(0xffe9c8, 4.4);
  sol.castShadow = true;
  sol.shadow.mapSize.set(4096, 4096);
  const s = sol.shadow.camera;
  sol.shadow.bias = -0.0004;
  sol.target.position.set(0, 3, -2);
  escena.add(sol, sol.target);
  escena.environment = crearEntorno(renderer);
  escena.environmentIntensity = 0.85;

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
