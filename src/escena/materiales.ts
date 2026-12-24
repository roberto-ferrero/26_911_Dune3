import * as THREE from 'three/webgpu';
import {
  Fn, abs, atan, attribute, cross, dFdx, dFdy, dot, float, floor, fract, length, max, min, mix, mx_noise_float, normalFlat, normalViewGeometry, normalize,
  positionGeometry, positionLocal, positionView, positionWorld, sign, sin, smoothstep, vec2, vec3,
} from 'three/tsl';
import { sombraLejana } from './sombraLejana';

type Numero = THREE.Node<'float'>;
type Vector = THREE.Node<'vec3'>;

const tinte = (hex: number) => {
  const c = new THREE.Color(hex);
  return vec3(c.r, c.g, c.b);
};

const basica = (hex: number, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardNodeMaterial({ color: hex, roughness: 0.95, metalness: 0, ...extra });

/** Metros que cubre un píxel. Sirve para apagar el detalle que ya no se puede ver y evitar parpadeos. */
const metrosPorPixel = () => length(vec2(length(dFdx(positionWorld)), length(dFdy(positionWorld))));

/** Inclina la normal según las diferencias de altura (en metros) entre píxeles vecinos. */
function conRelieve(altura: Numero, normal: Vector): Vector {
  return Fn(() => {
    const n = normal.toVar(), h = altura.toVar();
    const dx = dFdx(positionView).toVar(), dy = dFdy(positionView).toVar();
    const r1 = cross(dy, n), r2 = cross(n, dx);
    const det = dot(dx, r1).toVar();
    const g = r1.mul(dFdx(h)).add(r2.mul(dFdy(h))).mul(sign(det));
    return normalize(n.mul(abs(det)).sub(g));
  })();
}

/** Modifica la sombra que recibe un material. (Los tipos de three no declaran el argumento.) */
export function filtrarSombra(m: THREE.NodeMaterial, f: (sombra: Numero) => Numero) {
  m.receivedShadowNode = f as unknown as typeof m.receivedShadowNode;
}

interface Piedra {
  /** Recibe el atributo `ao`, la luz ambiente que llega a cada vértice. */
  ao?: boolean;
  /** Aristas vivas aunque la geometría suavice las normales. */
  plana?: boolean;
  lados?: THREE.Side;
  /** Juntas de encofrado y churretes para los muros grandes. */
  muro?: boolean;
}

/** Arenisca encofrada: tongadas horizontales, manchas, poros alargados y grano. */
function piedra(hex: number, { ao, plana, muro, lados = THREE.FrontSide }: Piedra = {}) {
  const m = basica(hex, { side: lados });
  const p = positionWorld;
  const px = metrosPorPixel().toVar();
  const visible = (frecuencia: number) => smoothstep(0.55, 0.15, px.mul(frecuencia));
  const mancha = mx_noise_float(p.mul(0.9)).mul(0.6).add(mx_noise_float(p.mul(3.1)).mul(0.4));
  const tongada = mx_noise_float(vec3(p.x.mul(0.35), p.y.mul(9), p.z.mul(0.35))).mul(visible(9));
  const chorreo = mx_noise_float(vec3(p.x.mul(7), p.y.mul(0.5), p.z.mul(7))).mul(visible(7));
  const grano = mx_noise_float(p.mul(170)).mul(visible(170));
  const arena = mx_noise_float(p.mul(48)).mul(visible(48));
  // Poros: huecos pequeños que se agrupan en franjas
  const campo = mx_noise_float(p.mul(vec3(52, 96, 52)));
  const grupo = smoothstep(-0.15, 0.35, mx_noise_float(vec3(p.x.mul(1.6), p.y.mul(5), p.z.mul(1.6))));
  const poro = smoothstep(0.36, 0.52, campo).mul(grupo).mul(visible(60)).toVar();
  let grande: Numero = mx_noise_float(p.mul(0.05)).mul(0.1).add(mx_noise_float(p.mul(0.21)).mul(0.08));
  if (muro) {
    const junta = (x: Numero, cada: number) => {
      const d = abs(fract(x.div(cada)).sub(0.5)).oneMinus().sub(0.5).mul(cada);
      return smoothstep(max(px.mul(1.2), 0.07), 0.02, d).mul(min(float(0.12).div(px), 1));
    };
    const a = p.x.add(p.z), piso = floor(p.y.div(5.2));
    const juntas = max(junta(p.y, 5.2), junta(a.add(fract(piso.mul(0.5)).mul(9)), 9));
    const pano = fract(sin(piso.mul(12.9).add(floor(a.add(fract(piso.mul(0.5)).mul(9)).div(9)).mul(78.2))).mul(43758.5)).sub(0.5);
    const lluvia = mx_noise_float(vec3(a.mul(0.9), p.y.mul(0.035), 3)).mul(0.13).add(mx_noise_float(vec3(a.mul(0.23), p.y.mul(0.02), 9)).mul(0.13));
    grande = grande.add(pano.mul(0.11)).add(lluvia).sub(juntas.mul(0.38));
  }
  const luz = float(1).add(grande).add(mancha.mul(0.13)).add(tongada.mul(0.09)).add(chorreo.mul(0.05)).add(arena.mul(0.09)).add(grano.mul(0.11)).sub(poro.mul(0.36));
  const base = mix(tinte(hex), tinte(hex).mul(vec3(1.0, 0.93, 0.84)), smoothstep(-0.3, 0.5, mancha));
  const abierto = ao ? attribute<'float'>('ao', 'float') : float(1);
  // En los rincones se acumula polvo ocre
  m.colorNode = base.mul(luz).mul(mix(vec3(0.6, 0.5, 0.4), vec3(1), abierto));
  if (ao) m.aoNode = abierto;
  m.roughnessNode = float(0.93);
  const altura = tongada.mul(0.0016).add(arena.mul(0.0007)).add(grano.mul(0.00035)).sub(poro.mul(0.0022));
  m.normalNode = conRelieve(altura, plana ? normalFlat : normalViewGeometry);
  return m;
}

/** Hormigón visto a cientos de metros: manchas grandes, churretes y juntas. */
function piedraLejana(hex: number, juntas = false) {
  const m = basica(hex);
  const p = positionWorld;
  const px = metrosPorPixel().toVar();
  const visible = (f: number) => smoothstep(0.55, 0.15, px.mul(f));
  const grande = mx_noise_float(p.mul(0.018));
  const media = mx_noise_float(p.mul(0.11)).mul(visible(0.11));
  const fina = mx_noise_float(p.mul(vec3(0.7, 1.6, 0.7))).mul(visible(1.6));
  const grano = mx_noise_float(p.mul(4)).mul(visible(4));
  let luz: Numero = float(1).add(grande.mul(0.16)).add(media.mul(0.14)).add(fina.mul(0.12)).add(grano.mul(0.12));
  if (juntas) {
    // Cada losa es un cubo unidad escalado: las juntas la parten en dos a lo largo y en tres a lo alto
    const q = positionGeometry;
    const a = abs(q.x).mul(120), b = abs(fract(q.z.mul(3)).sub(0.5)).oneMinus().sub(0.5).mul(33);
    const junta = smoothstep(1.3, 0.5, min(a, b));
    luz = luz.mul(junta.mul(0.5).oneMinus());
    // Churretes que bajan por la pendiente
    luz = luz.add(mx_noise_float(vec3(q.x.mul(46), q.z.mul(2.2), p.z.mul(0.004))).mul(0.12));
  }
  m.colorNode = tinte(hex).mul(luz);
  filtrarSombra(m, (sombra) => sombra.mul(sombraLejana(p)));
  return m;
}

/** Explanada de tierra clara y pisada. */
function tierra(hex: number) {
  const m = basica(hex);
  const p = positionWorld;
  const px = metrosPorPixel().toVar();
  const visible = (f: number) => smoothstep(0.55, 0.15, px.mul(f));
  const luz = float(1).add(mx_noise_float(p.mul(0.012)).mul(0.14)).add(mx_noise_float(p.mul(0.16)).mul(0.14).mul(visible(0.16)))
    .add(mx_noise_float(p.mul(1.3)).mul(0.16).mul(visible(1.3))).add(mx_noise_float(p.mul(11)).mul(0.18).mul(visible(11)));
  m.colorNode = tinte(hex).mul(luz);
  filtrarSombra(m, (sombra) => sombra.mul(sombraLejana(p)));
  return m;
}

/**
 * La pared cóncava: bandas concéntricas de incisiones cortas que apuntan al
 * centro, y anillos torneados alrededor del eje. `positionLocal.xy` parte de él.
 */
function paredCincelada() {
  const m = basica(0xffffff, { side: THREE.DoubleSide, envMapIntensity: 0.75 });
  const p = positionLocal;
  const px = metrosPorPixel().toVar();
  const visible = (f: number) => smoothstep(0.6, 0.18, px.mul(f));
  const r = length(p.xy).toVar();
  const alabeo = mx_noise_float(p.mul(0.55)).mul(0.5);
  const giro = atan(p.x, p.y).div(Math.PI * 2);
  const incisiones = (alto: number, porMetro: number, fase: number) => {
    const br = r.add(alabeo).div(alto).add(fase);
    const banda = floor(br);
    // Número entero de incisiones por vuelta, para que no se note el cierre del círculo
    const vueltas = floor(banda.add(0.5).mul(alto * Math.PI * 2 * porMetro)).max(8);
    const s = giro.mul(vueltas);
    const torcida = mx_noise_float(vec3(p.x.mul(2.2), p.y.mul(2.2), banda.mul(7.3))).mul(1.9);
    const n = mx_noise_float(vec3(s.add(torcida), br.mul(1.9), banda.mul(13.7)));
    return smoothstep(0.02, 0.42, n).mul(smoothstep(0, 0.16, fract(br)).mul(smoothstep(1, 0.84, fract(br))).mul(0.75).add(0.25));
  };
  // Cada capa se funde con su media cuando sus cortes ya no caben en un píxel, como en las vistas de refilón
  const talla = max(max(
    mix(float(0.14), incisiones(0.62, 17, 0.61).mul(0.85), visible(12)),
    mix(float(0.16), incisiones(0.46, 34, 0), visible(24))),
    mix(float(0.12), incisiones(0.33, 56, 0.37).mul(0.7), visible(44))).toVar();
  // Zona torneada junto al eje: surcos finos y continuos
  const torno = smoothstep(2.35, 2.1, r).toVar();
  const surcos = sin(r.mul(78).add(mx_noise_float(p.mul(1.4)).mul(1.6))).mul(0.5).add(0.5).mul(visible(13)).mul(mx_noise_float(vec3(r.mul(9), 1, 2)).mul(0.5).add(0.6));
  const canal = smoothstep(0.13, 0.03, abs(r.sub(2.2))).add(smoothstep(0.09, 0.02, abs(r.sub(1.45))).mul(0.6)).min(1);
  const hendido = mix(talla, surcos.mul(0.35), torno).toVar();
  const anillo = mx_noise_float(vec3(r.mul(1.15), 4.2, 8.1)).mul(0.22).add(mx_noise_float(vec3(r.mul(3.7), 1.2, 3.1)).mul(0.1));
  const mancha = mx_noise_float(p.mul(0.5)).mul(0.22).add(mx_noise_float(p.mul(2.7)).mul(0.14));
  const grano = mx_noise_float(p.mul(60)).mul(0.13).mul(visible(60));
  const luz = float(1).add(anillo).add(mancha).add(grano).mul(hendido.mul(0.62).oneMinus()).mul(canal.mul(0.55).oneMinus());
  const base = mix(vec3(0.047, 0.033, 0.025), vec3(0.08, 0.057, 0.041), smoothstep(-0.35, 0.4, mancha.add(anillo)));
  m.colorNode = base.mul(luz);
  m.normalNode = conRelieve(hendido.mul(-0.007).sub(canal.mul(0.03)).add(grano.mul(0.01)), normalViewGeometry.mul(sign(dot(normalViewGeometry, positionView)).negate()));
  // El sol entra de refilón: solo se nota como un tono más cálido
  filtrarSombra(m, (sombra) => sombra.mul(0.3));
  return m;
}

/** Marcos y paneles oscuros junto a la ranura. */
function piedraOscura(hex: number) {
  const m = piedra(hex, { plana: true, lados: THREE.DoubleSide });
  m.envMapIntensity = 0.75;
  filtrarSombra(m, (sombra) => sombra.mul(0.3));
  return m;
}

export const mat = {
  piedraClara: piedra(0xd9cbb0, { ao: true }),
  moldura: piedra(0xd5c6a9, { plana: true, lados: THREE.DoubleSide }),
  piedraMedia: piedra(0xc8b697, { ao: true }),
  muro: piedra(0xdacbad, { muro: true }),
  losa: piedraLejana(0xd2bf99, true),
  viga: piedraLejana(0xe2d2ae),
  losaOscura: piedraLejana(0xa98c66),
  hueco: basica(0x4a3826),
  suelo: tierra(0xd3bd90),
  ranura: basica(0x0d0806, { side: THREE.DoubleSide, envMapIntensity: 0.3 }),
  marcoRanura: piedraOscura(0x4b3d33),
  concavidad: paredCincelada(),
  vestido: basica(0xf4f1ec, { roughness: 0.75, side: THREE.DoubleSide }),
  gasa: new THREE.MeshStandardNodeMaterial({
    color: 0xf7f6f4,
    roughness: 0.8,
    transparent: true,
    opacity: 0.6,
    emissive: 0xf7f1e6,
    emissiveIntensity: 0.18,
    depthWrite: false,
    side: THREE.DoubleSide,
  }),
};

const conAo = new Set<THREE.Material>([mat.piedraClara, mat.piedraMedia]);

/** Rellena el atributo `ao` en las mallas que no lo traen calculado. */
export function completarAo(raiz: THREE.Object3D) {
  raiz.traverse((o) => {
    const malla = o as THREE.Mesh;
    if (!malla.isMesh || !conAo.has(malla.material as THREE.Material) || malla.geometry.attributes.ao) return;
    malla.geometry.setAttribute('ao', new THREE.BufferAttribute(new Float32Array(malla.geometry.attributes.position.count).fill(1), 1));
  });
}
