import * as THREE from 'three/webgpu';
import { FONDO } from './capas';
import { dot, float, positionWorld, step, texture, uniform, vec2, vec4 } from 'three/tsl';

/**
 * Sombras de las gradas. Cubren 2,8 km y solo cambian al mover el sol, así que
 * se guardan en una textura con la distancia al sol en vez de repetirse en cada fotograma.
 */
const MITAD = 1400;
const TAMANO = 4096;
const CENTRO = new THREE.Vector3(0, -90, 1150);

const destino = new THREE.RenderTarget(TAMANO, TAMANO, {
  type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
});
const uDerecha = uniform(new THREE.Vector3(1, 0, 0));
const uArriba = uniform(new THREE.Vector3(0, 1, 0));
const uSol = uniform(new THREE.Vector3(0, 1, 0));
const uCentro = uniform(CENTRO);

/** Parte del sol que llega a un punto de la plaza, de 0 a 1. */
export function sombraLejana(p: THREE.Node<'vec3'>): THREE.Node<'float'> {
  const d = p.sub(uCentro);
  const u = vec2(dot(d, uDerecha), dot(d, uArriba)).div(MITAD * 2).add(0.5);
  const altura = dot(d, uSol).add(1.6);
  const muestra = (x: number, y: number) =>
    step(texture(destino.texture, vec2(u.x, u.y.oneMinus()).add(vec2(x, y).div(TAMANO))).r, altura);
  return float(0).add(muestra(-0.9, -0.4)).add(muestra(0.4, -0.9)).add(muestra(0.9, 0.4)).add(muestra(-0.4, 0.9)).add(muestra(0, 0)).div(5);
}

/** Vuelve a calcular las sombras; `objetos` son los que las proyectan. */
export function actualizarSombraLejana(renderer: THREE.WebGPURenderer, objetos: THREE.Object3D[], haciaSol: THREE.Vector3) {
  const camara = new THREE.OrthographicCamera(-MITAD, MITAD, MITAD, -MITAD, 10, 8000);
  camara.position.copy(CENTRO).addScaledVector(haciaSol, 4000);
  camara.layers.enable(FONDO);
  camara.lookAt(CENTRO);
  camara.updateMatrixWorld();
  camara.matrixWorld.extractBasis(uDerecha.value, uArriba.value, uSol.value);

  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, blending: THREE.NoBlending });
  material.outputNode = vec4(dot(positionWorld.sub(uCentro), uSol), 0, 0, 1);
  const escena = new THREE.Scene();
  escena.overrideMaterial = material;
  const madres = objetos.map((o) => o.parent);
  escena.add(...objetos);
  const color = renderer.getClearColor(new THREE.Color() as never), alfa = renderer.getClearAlpha(), antes = renderer.getRenderTarget();
  renderer.setClearColor(new THREE.Color(-1e6, 0, 0), 1);
  renderer.setRenderTarget(destino);
  renderer.render(escena, camara);
  renderer.setRenderTarget(antes);
  renderer.setClearColor(color as never, alfa);
  objetos.forEach((o, i) => madres[i]?.add(o));
  material.dispose();
}
