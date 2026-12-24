import * as THREE from 'three/webgpu';
import { cameraPosition, color, exp, fog, length, max, mix, mx_noise_float, normalize, positionLocal, positionWorld, smoothstep, time, vec3 } from 'three/tsl';
import { CERCA, FONDO, alFondo } from './capas';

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

export function crearLuz(escena: THREE.Scene, renderer: THREE.WebGPURenderer, sombra: number) {
  const bruma = color(0xf0ddb6);
  // El cielo es una malla y no el fondo de la escena, para poder dibujarlo en la capa lejana
  const cielo = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false }));
  cielo.material.colorNode = mix(bruma, color(0xc3c3b6), smoothstep(0.02, 0.55, normalize(positionLocal).y)).mul(1.15);
  cielo.scale.setScalar(8000);
  cielo.renderOrder = -10;
  cielo.frustumCulled = false;
  escena.add(alFondo(cielo));

  // Polvo en suspensión: se espesa con la distancia y a ras de suelo, y va a la deriva
  const distancia = length(positionWorld.sub(cameraPosition));
  const altura = max(positionWorld.y.add(90), 0);
  const nube = mx_noise_float(positionWorld.mul(vec3(0.0042, 0.011, 0.0042)).add(vec3(time.mul(0.022), 0, time.mul(0.013)))).mul(0.55)
    .add(mx_noise_float(positionWorld.mul(0.017).add(vec3(time.mul(0.045), 0, 0))).mul(0.25)).add(1);
  const espesor = distancia.mul(0.00013).add(distancia.sub(60).max(0).mul(0.00012).mul(exp(altura.div(-38))).mul(nube));
  escena.fogNode = fog(bruma, exp(espesor.negate()).oneMinus().mul(0.94));

  const sol = new THREE.DirectionalLight(0xffe9c8, 4.4);
  sol.castShadow = true;
  sol.shadow.mapSize.set(sombra, sombra);
  const s = sol.shadow.camera;
  sol.shadow.bias = -0.0004;
  sol.target.position.set(0, 3, -2);
  sol.layers.enable(FONDO);
  sol.shadow.camera.layers.set(CERCA);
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
