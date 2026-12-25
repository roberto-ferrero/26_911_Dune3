import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, cameraPosition, clamp, cross, dot, float, length, max, mix, mx_fractal_noise_float, mx_noise_float, normalize,
  normalGeometry, normalView, positionGeometry, positionLocal, positionWorld, pow, select, smoothstep, sqrt, step, transformNormalToView, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { melenaQuieta } from '../tela/melena';
import { crearAndroide } from './androide';
import { CUERPO, cargarFigura, type Figura } from './figura';
import { mat } from './materiales';
import { Pose } from './pose';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * Positivo donde el vestido deja ver la piel: espalda abierta hasta la cintura,
 * escote y manos. Aproximadamente en metros. Coincide con el recorte de armar.py.
 */
const abierto = Fn(([p]: [THREE.Node<'vec3'>]) => {
  const x = abs(p.x);
  const ancho = sqrt(clamp(p.y.sub(1.085).div(0.155), 0, 1)).mul(0.125);
  const espalda = select(p.y.greaterThan(1.085), ancho.sub(x), float(-0.05));
  const escote = max(p.y.sub(1.392).sub(pow(max(x.sub(0.04), 0), 1.5).mul(1.6)), -0.05).sub(max(x.sub(0.12), 0).mul(3));
  const torso = select(p.z.lessThan(-0.03), espalda, escote);
  // Puños: planos perpendiculares a cada muñeca
  const puno = (lado: 'izq' | 'der') => {
    const a = new THREE.Vector3(...CUERPO.muneca[lado]), b = new THREE.Vector3(...CUERPO.nudillo[lado]);
    const d = b.sub(a).normalize();
    return dot(p.sub(vec3(a.x, a.y, a.z)), vec3(d.x, d.y, d.z)).sub(0.004);
  };
  const manga = select(p.x.greaterThan(0), puno('izq'), puno('der'));
  return select(x.greaterThan(0.4), manga, torso);
});

/** Relieve de la normal a partir de un campo de altura en metros. */
const relieve = (cuerpo: ReturnType<Pose['nodos']>, altura: (p: THREE.Node<'vec3'>) => THREE.Node<'float'>, paso: number) => Fn(() => {
  const p = positionGeometry;
  const h = altura(p);
  const g = vec3(altura(p.add(vec3(paso, 0, 0))).sub(h), altura(p.add(vec3(0, paso, 0))).sub(h), altura(p.add(vec3(0, 0, paso))).sub(h)).div(paso);
  const n = normalize(normalGeometry);
  return transformNormalToView(normalize(normalize(cuerpo.normal).sub(cuerpo.giro.mul(g.sub(n.mul(dot(g, n)))))));
})();

/** `silicona` vale 1 en el androide: una piel lisa y de un solo tono, sin poros, pecas ni sangre. */
function materialPiel(haciaSol: THREE.UniformNode<'vec3', THREE.Vector3>, pose: Pose, silicona: THREE.UniformNode<'float', number>) {
  const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.5, clearcoat: 0.2, clearcoatRoughness: 0.34, sheen: 0.35, sheenRoughness: 0.55, sheenColor: new THREE.Color(0.75, 0.5, 0.4) });
  const viva = silicona.oneMinus();
  const zonas = attribute<'vec4'>('zonas', 'vec4').mul(viva); // labios, uñas, párpados, cuero cabelludo
  const cielo = attribute<'float'>('cielo', 'float'); // cuánto se abre cada punto al exterior
  const p = positionGeometry;
  const cuerpo = pose.nodos(true);
  m.positionNode = cuerpo.posicion;
  const mancha = (x: number, y: number, z: number, r: number) => smoothstep(r, 0, length(vec3(abs(p.x).sub(x), p.y.sub(y), p.z.sub(z))));
  const rostro = smoothstep(1.50, 1.54, p.y).mul(smoothstep(-0.06, -0.01, p.z));

  // Tono: manchas grandes y pequeñas, nunca uniforme
  const nubes = mx_fractal_noise_float(p.mul(27), 3).mul(0.5).add(0.5);
  const moteado = mx_fractal_noise_float(p.mul(170).add(5), 2).mul(0.5).add(0.5);
  let c: THREE.Node<'vec3'> = mix(vec3(0.47, 0.285, 0.198), vec3(0.575, 0.37, 0.27), nubes.mul(0.65).add(moteado.mul(0.35)));
  // Sangre bajo la piel en mejillas, nariz, orejas, barbilla, nudillos y yemas; frente más amarilla
  const sangre = mancha(0.044, 1.578, 0.028, 0.036).mul(0.27).add(mancha(0, 1.572, 0.062, 0.02).mul(0.4)).add(mancha(0, 1.513, 0.045, 0.022).mul(0.2))
    .add(mancha(0.075, 1.59, -0.045, 0.04).mul(0.35)).add(smoothstep(0.69, 0.76, abs(p.x)).mul(0.3)).mul(moteado.mul(0.8).add(0.6));
  c = mix(c, vec3(0.56, 0.2, 0.14), sangre.clamp(0, 0.6));
  c = mix(c, vec3(0.56, 0.385, 0.25), mancha(0, 1.672, 0.02, 0.05).mul(0.45));
  // Ojeras y nacimiento de los ojos, más fríos
  c = mix(c, vec3(0.38, 0.215, 0.175), mancha(0.026, 1.600, 0.016, 0.017).mul(0.4).mul(rostro));
  // Pecas y lunares muy tenues
  const peca = smoothstep(0.52, 0.75, mx_noise_float(p.mul(430))).mul(smoothstep(0.075, 0.03, length(vec3(p.x, p.y.sub(1.587), p.z.sub(0.035)))));
  c = mix(c, vec3(0.30, 0.155, 0.09), peca.mul(0.3));
  // Labios: más oscuros en la línea donde se juntan, con estrías verticales
  const estrias = mx_noise_float(vec3(p.x.mul(1500), p.y.mul(190), p.z.mul(190))).mul(0.5).add(0.5);
  const labio = zonas.x.mul(moteado.mul(0.15).add(0.85));
  c = mix(c, mix(vec3(0.38, 0.115, 0.095), vec3(0.50, 0.185, 0.155), estrias.mul(cielo)), labio.mul(0.86));
  c = mix(c, vec3(0.64, 0.41, 0.34), zonas.y.mul(0.7));
  // Sombra tostada en el párpado, y la raíz de las pestañas
  c = mix(c, vec3(0.255, 0.125, 0.09), zonas.z.mul(0.5));
  // Cuero cabelludo: solo se entrevé entre las hebras
  c = mix(c, vec3(0.05, 0.028, 0.02), smoothstep(0.25, 1, zonas.w).mul(mx_noise_float(p.mul(310)).mul(0.25).add(0.7)));
  c = mix(c, vec3(0.55, 0.3, 0.2), silicona);
  // Los huecos no se ven negros: la luz que rebota dentro de la piel los tiñe de rojo
  const hueco = cielo.oneMinus();
  c = c.mul(mix(vec3(1), mix(vec3(0.62, 0.36, 0.3), vec3(0.7, 0.58, 0.52), silicona), hueco.mul(0.85)));
  m.colorNode = c.mul(mx_noise_float(p.mul(900)).mul(0.07).mul(viva).add(1));
  m.aoNode = cielo.mul(0.85).add(0.15);

  // Más brillo en frente, nariz, párpados y labios; mate en las mejillas
  const grasa = mancha(0, 1.655, 0.045, 0.045).add(mancha(0, 1.59, 0.06, 0.028)).add(mancha(0, 1.51, 0.045, 0.018)).clamp(0, 1).mul(viva);
  m.roughnessNode = float(0.56).sub(grasa.mul(0.12)).sub(zonas.x.mul(0.2)).sub(zonas.y.mul(0.24)).add(moteado.sub(0.5).mul(0.12)).add(zonas.w.mul(0.4)).sub(silicona.mul(0.1));
  m.clearcoatNode = zonas.w.oneMinus().mul(grasa.mul(0.25).add(zonas.x.mul(0.5)).add(0.1)).mul(cielo);
  m.specularIntensityNode = zonas.w.mul(-0.9).add(1).mul(cielo);
  // Poros, arrugas finas y el relieve suave que rompe el brillo liso del plástico
  m.normalNode = relieve(cuerpo, (q) => {
    const poros = mx_noise_float(q.mul(1250)).mul(0.000045);
    const fino = mx_noise_float(q.mul(420)).mul(0.00007);
    const ancho = mx_noise_float(q.mul(95)).mul(0.00022);
    return poros.add(fino).mul(viva).add(ancho.mul(silicona.mul(0.6).oneMinus())).add(mx_noise_float(vec3(q.x.mul(1500), q.y.mul(190), q.z.mul(190))).mul(zonas.x).mul(0.00016));
  }, 0.0003);
  // La luz se difunde bajo la piel: el rojo llega más lejos y tiñe el borde de la sombra
  const nl = dot(normalView, haciaSol.transformDirection(THREE.TSL.cameraViewMatrix));
  const difusa = (ancho: number) => max(nl.add(ancho).div((1 + ancho) * (1 + ancho)), 0).sub(max(nl, 0)).max(0);
  m.emissiveNode = c.mul(vec3(difusa(0.45), difusa(0.18), difusa(0.1))).mul(silicona.mul(-0.6).add(0.85)).mul(cielo).mul(zonas.w.oneMinus());
  return m;
}

export function materialRaso(haciaSol: THREE.UniformNode<'vec3', THREE.Vector3>) {
  const m = new THREE.MeshPhysicalNodeMaterial({
    color: 0xf3f0ec, roughness: 0.46, sheen: 0.6, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xffffff), side: THREE.DoubleSide,
  });
  // La tela blanca fina deja pasar parte de la luz
  const nl = dot(normalView, haciaSol.transformDirection(THREE.TSL.cameraViewMatrix));
  m.emissiveNode = vec3(1, 0.95, 0.88).mul(max(nl.negate(), 0).mul(0.22).add(0.05));
  return m;
}

function materialCorpino(haciaSol: THREE.UniformNode<'vec3', THREE.Vector3>, pose: Pose) {
  const m = materialRaso(haciaSol);
  const cuerpo = pose.nodos();
  const f = abierto(positionGeometry);
  m.opacityNode = step(f, 0);
  m.alphaTest = 0.5;
  // Dobladillo: el borde se hunde un poco y recoge sombra
  const dobladillo = smoothstep(-0.007, -0.004, f).mul(0.25).add(smoothstep(-0.0015, 0, f).mul(0.35));
  m.colorNode = vec3(0.90, 0.875, 0.845).mul(dobladillo.oneMinus());
  // Bajo la falda se recoge hacia dentro para no asomar
  const eje = vec3(0, positionGeometry.y, 0.02);
  m.positionNode = cuerpo.posicion.sub(normalize(positionGeometry.sub(eje)).mul(smoothstep(1.062, 1.04, positionGeometry.y).mul(0.022)));
  m.normalNode = relieve(cuerpo, (q) => {
    // Arrugas finas: tensas en el torso, más marcadas en las mangas
    const manga = smoothstep(0.16, 0.26, abs(q.x));
    const larga = mx_noise_float(q.mul(vec3(22, 60, 40))).mul(0.0011);
    const fina = mx_noise_float(q.mul(vec3(95, 48, 70))).mul(0.0006);
    const torso = mx_noise_float(q.mul(vec3(30, 9, 24))).mul(0.0014).add(mx_noise_float(q.mul(vec3(55, 16, 40))).mul(0.0007));
    return mix(torso, larga.add(fina), manga);
  }, 0.0015);
  return m;
}

type Hebra = { posicion: THREE.Node<'vec3'>; tangente: THREE.Node<'vec3'> };

/** Cinta que mira siempre a la cámara. `grueso` va en metros; de lejos nunca baja de `minimo` por metro de distancia. */
function cinta3d(m: THREE.NodeMaterial, hebra: Hebra, grueso: THREE.Node<'float'>, minimo: number) {
  const h = attribute<'vec4'>('hebra', 'vec4');
  const punto = hebra.posicion.toVar();
  const vista = cameraPosition.sub(punto);
  const lado = normalize(cross(hebra.tangente, vista));
  m.positionNode = Fn(() => punto.add(lado.mul(h.x).mul(max(grueso, length(vista).mul(minimo)))))();
}

function materialPelo(haciaSol: THREE.UniformNode<'vec3', THREE.Vector3>, pose: Pose, hebra: Hebra) {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 1 });
  const h = attribute<'vec4'>('hebra', 'vec4');
  const cuerpo = attribute<'vec2'>('guia', 'vec2').y;
  // De lejos, una hebra nunca baja de medio píxel: así no parpadea
  cinta3d(m, hebra, float(0.00026).mul(cuerpo).mul(smoothstep(0.5, 1, h.y).mul(0.7).oneMinus()).mul(h.z.mul(0.6).add(0.7)), 0.0001);
  const tv = varying(hebra.tangente), hv = varying(h), a = pose.nodoHueso('head');
  // Castaño muy oscuro, con puntas algo más claras y cada mechón de un tono
  const color = mix(vec3(0.006, 0.0036, 0.0029), vec3(0.021, 0.0118, 0.0078), hv.z.mul(0.6).add(hv.y.mul(hv.y).mul(0.4)));
  const l = haciaSol, vis = normalize(cameraPosition.sub(positionWorld)), T = normalize(tv);
  // Marschner simplificado: brillo blanco de la superficie, otro teñido y corrido hacia la punta, y la luz que atraviesa la hebra a contraluz
  const senoTL = sqrt(max(dot(T, l).pow(2).oneMinus(), 0)), senoTV = sqrt(max(dot(T, vis).pow(2).oneMinus(), 0));
  const angulo = dot(T, normalize(l.add(vis))).add(hv.z.sub(0.5).mul(0.14));
  const lobulo = (corrido: number, ancho: number) => { const x = angulo.add(corrido).div(ancho); return x.mul(x).negate().exp(); };
  const giroHebra = dot(normalize(vis.sub(T.mul(dot(T, vis)))), normalize(l.sub(T.mul(dot(T, l))))); // 1 = la luz viene de detrás de la cámara
  const superficie = lobulo(-0.05, 0.075).mul(0.3).mul(giroHebra.mul(0.5).add(0.5).sqrt());
  const interior = lobulo(0.09, 0.16).mul(0.42);
  const contraluz = lobulo(0.02, 0.2).mul(pow(max(giroHebra.negate(), 0), 3)).mul(2.6);
  // Sombra de la propia melena: la cara de la cabeza que mira al sol recibe la luz
  const centro = varying(a.mul(vec4(0, 1.6, -0.055, 1)).xyz);
  const afuera = normalize(vec3(positionWorld.x.sub(centro.x), positionWorld.y.sub(centro.y).max(0), positionWorld.z.sub(centro.z)));
  const luz = smoothstep(-0.3, 0.7, dot(afuera, l));
  const raices = smoothstep(0, 0.1, hv.y).mul(0.45).add(0.55);
  const tapado = hv.w.mul(hv.w).mul(0.95).add(0.07);
  const directa = color.mul(senoTL).mul(2.4).add(vec3(1, 0.94, 0.86).mul(superficie)).add(sqrt(color).mul(vec3(1, 0.82, 0.66)).mul(interior)).mul(luz)
    .add(sqrt(color).mul(vec3(1, 0.62, 0.36)).mul(contraluz).mul(hv.w));
  const ambiente = color.mul(1.7).add(vec3(0.62, 0.72, 0.95).mul(0.02).mul(senoTV).mul(smoothstep(-0.2, 0.9, afuera.y)));
  m.colorNode = vec3(0);
  m.emissiveNode = directa.add(ambiente).mul(raices).mul(tapado);
  return m;
}

/** Pestañas y cejas: van con la cabeza, y las pestañas bajan con el párpado. */
function materialVello(pose: Pose) {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.55 });
  const h = attribute<'vec4'>('hebra', 'vec4');
  const pestana = step(0.95, h.z);
  m.colorNode = varying(mix(vec3(0.013, 0.0065, 0.0035), vec3(0.0035, 0.0022, 0.0018), pestana));
  const cabeza = pose.nodoHueso('head');
  const sitio = positionGeometry.add(attribute<'vec3'>('parpado', 'vec3').mul(pose.uParpado));
  cinta3d(m, { posicion: cabeza.mul(vec4(sitio, 1)).xyz, tangente: normalize(cabeza.mul(vec4(attribute<'vec3'>('tangente', 'vec3'), 0)).xyz) },
    mix(float(0.00007), float(0.000105), pestana).mul(h.z).mul(h.y.mul(0.8).oneMinus()), 0.000032);
  return m;
}

function crearOjo({ radio, centro, mira }: Figura['ojos'][number], haciaSol: THREE.UniformNode<'vec3', THREE.Vector3>) {
  const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.5, specularIntensity: 0.25, clearcoat: 1, clearcoatRoughness: 0.035 });
  const n = normalize(positionLocal);
  // Distancia al centro del iris, en radios del iris: 5,9 mm
  const r = length(n.xy).mul(radio / 0.0059).toVar(), delante = step(0, n.z);
  const giro = n.y.atan(n.x);
  const fibras = mx_noise_float(vec2(giro.mul(13), r.mul(2.2))).mul(0.5).add(mx_noise_float(vec2(giro.mul(31), r.mul(4))).mul(0.3)).add(0.55);
  const iris = mix(vec3(0.075, 0.036, 0.016), vec3(0.03, 0.0145, 0.008), smoothstep(0.35, 0.95, r)).mul(fibras.mul(1.15).add(0.25)).mul(smoothstep(1.02, 0.84, r).mul(0.85).add(0.15));
  const venas = smoothstep(0.42, 0.62, abs(mx_noise_float(n.mul(vec3(26, 44, 26))))).mul(smoothstep(1.3, 2.1, r)).mul(0.22);
  const blanco = mix(mix(vec3(0.60, 0.545, 0.50), vec3(0.52, 0.30, 0.25), smoothstep(1.35, 2.15, r).mul(0.65)), vec3(0.48, 0.12, 0.08), venas);
  const color = mix(mix(blanco, iris, smoothstep(1.05, 0.95, r).mul(delante)), vec3(0.0015), smoothstep(0.35, 0.3, r).mul(delante));
  // El párpado y las pestañas dan sombra a la parte alta del globo, que además es una bola: se oscurece hacia los lados
  const arriba = smoothstep(0.42, 0.02, varying(positionLocal.y.div(radio)));
  m.colorNode = color.mul(arriba.mul(0.72).add(0.28));
  m.aoNode = arriba.mul(0.7).add(0.3);
  m.clearcoatNode = arriba.mul(0.75).add(0.25).mul(smoothstep(1.05, 0.9, r).mul(delante).mul(0.65).oneMinus());
  // La córnea recoge la luz por el lado contrario y la reparte por el iris
  m.emissiveNode = iris.mul(smoothstep(1.0, 0.9, r)).mul(smoothstep(0.32, 0.4, r)).mul(delante).mul(max(dot(vec3(0, 0, 1), haciaSol), 0)).mul(arriba).mul(1.2);
  const malla = new THREE.Mesh(new THREE.SphereGeometry(radio, 48, 32), m);
  malla.position.copy(centro);
  return { malla, base: new THREE.Quaternion().setFromUnitVectors(v(0, 0, 1), mira) };
}

export const FIGURAS = [{ id: 'mujer', nombre: 'Mujer' }, { id: 'androide', nombre: 'Androide' }] as const;
export type IdFigura = (typeof FIGURAS)[number]['id'];
const CLAVE = 'dune3.figura';

/** La de la dirección, o la que se eligió la última vez. */
export function elegirFigura(pedida: string | null): IdFigura {
  let guardada: string | null = null;
  try { guardada = localStorage.getItem(CLAVE); } catch { /* sin almacenamiento */ }
  return FIGURAS.find((f) => f.id === (pedida ?? guardada))?.id ?? 'mujer';
}

export function recordarFigura(id: IdFigura) {
  try { localStorage.setItem(CLAVE, id); } catch { /* sin almacenamiento no se recuerda */ }
}

/** Los triángulos que no tocan ninguno de los vértices `tapados`. */
function sinTapados(g: THREE.BufferGeometry, tapados: Int32Array) {
  const fuera = new Uint8Array(g.attributes.position.count), idx = g.index!.array;
  for (const i of tapados) fuera[i] = 1;
  return Uint32Array.from(idx).filter((_, i) => { const t = i - (i % 3); return !(fuera[idx[t]] || fuera[idx[t + 1]] || fuera[idx[t + 2]]); });
}

/** La mujer con el corpiño, sin la falda ni las telas, que se simulan aparte. */
export async function crearMujer(pelo = 1) {
  const figura = await cargarFigura(pelo);
  const haciaSol = uniform(new THREE.Vector3(0, 1, 0));
  const g = new THREE.Group();
  g.name = 'mujer';
  const pose = new Pose(figura.esqueleto);
  const silicona = uniform(0);
  const piel = new THREE.Mesh(figura.piel, materialPiel(haciaSol, pose, silicona));
  const vestido = new THREE.Mesh(figura.vestido, materialCorpino(haciaSol, pose));
  const melena = new THREE.Mesh(figura.pelo, materialPelo(haciaSol, pose, melenaQuieta(pose)));
  const vello = new THREE.Mesh(figura.vello, materialVello(pose));
  for (const m of [piel, vestido, melena, vello]) {
    m.castShadow = m.receiveShadow = m !== vello;
    m.frustumCulled = false; // se mueven en el sombreador
  }
  const globos = figura.ojos.map((o) => crearOjo(o, haciaSol));
  const ojos = new THREE.Group();
  ojos.matrixAutoUpdate = false;
  ojos.add(...globos.map((o) => o.malla));
  g.add(piel, vestido, melena, vello, ojos);
  let androide: Awaited<ReturnType<typeof crearAndroide>> | null = null, cual: IdFigura = 'mujer';
  const pielEntera = figura.piel.index!;
  let pielAndroide = pielEntera;
  const mirar = new THREE.Quaternion(), angulos = new THREE.Euler(0, 0, 0, 'YXZ');
  return {
    grupo: g, haciaSol: haciaSol.value, pose, mallas: [figura.piel, figura.vestido], guias: figura.guias,
    /** Con WebGPU, la melena pasa a seguir a sus guías simuladas. */
    soltarMelena(hebra: Hebra) {
      melena.material.dispose();
      melena.material = materialPelo(haciaSol, pose, hebra);
    },
    get figura() { return cual; },
    /** Lleva un punto a la coraza del androide; con la mujer, `null`. */
    get coraza() { return cual === 'androide' && androide ? androide.asentar : null; },
    /** Cambia entre la mujer y el androide. Las piezas del androide se cargan la primera vez que se pide. */
    async ponerFigura(id: IdFigura) {
      const anterior = cual;
      cual = id;
      if (id === 'androide' && !androide) {
        const nuevo = await crearAndroide(pose).catch((e: unknown) => { cual = anterior; throw e; });
        if (!androide) {
          pielAndroide = new THREE.BufferAttribute(sinTapados(figura.piel, nuevo.tapada), 1);
          g.add((androide = nuevo).grupo);
        }
        androide.actualizar();
      }
      const maquina = cual === 'androide';
      silicona.value = maquina ? 1 : 0;
      figura.piel.setIndex(maquina ? pielAndroide : pielEntera);
      melena.visible = vello.visible = ojos.visible = !maquina;
      if (androide) androide.grupo.visible = maquina;
    },
    actualizar(dt = 0) {
      pose.actualizar(dt);
      androide?.actualizar();
      ojos.matrix.copy(pose.desdeAlzada[pose.hueso('head')]);
      ojos.matrixWorldNeedsUpdate = true;
      const { mirada } = pose.vida;
      mirar.setFromEuler(angulos.set(THREE.MathUtils.degToRad(-mirada.y), THREE.MathUtils.degToRad(mirada.x), 0));
      for (const { malla, base } of globos) malla.quaternion.copy(base).multiply(mirar);
    },
  };
}

/** Falda fija para los navegadores que no pueden simular la tela. */
export function crearFaldaFija() {
  const perfil = [[0.14, 1.06], [0.175, 0.9], [0.21, 0.7], [0.26, 0.4], [0.33, 0.1], [0.4, 0.005]].map(([r, y]) => new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(new THREE.SplineCurve(perfil).getPoints(60).reverse(), 160);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), a = Math.atan2(pos.getZ(i), pos.getX(i));
    const k = 1 + Math.max(0, 0.95 - y) * 0.1 * Math.sin(a * 15 + Math.sin(a * 3) * 1.5);
    pos.setXYZ(i, pos.getX(i) * k, y, pos.getZ(i) * k * 0.82);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat.vestido);
  m.castShadow = m.receiveShadow = true;
  return m;
}
/** Cinta que sigue una curva; `giro` tuerce la tela a lo largo del recorrido. */
function cinta(puntos: THREE.Vector3[], ancho0: number, ancho1: number, giro: number, fase: number) {
  const curva = new THREE.CatmullRomCurve3(puntos);
  const nu = 60, nv = 14;
  const pos: number[] = [], idx: number[] = [];
  const lado = v(0, 0, 0), normal = v(0, 0, 0);
  for (let i = 0; i <= nu; i++) {
    const t = i / nu;
    const p = curva.getPointAt(t);
    const tan = curva.getTangentAt(t);
    lado.crossVectors(tan, v(0, 0, 1)).normalize();
    lado.applyAxisAngle(tan, giro * t + fase);
    normal.crossVectors(tan, lado);
    const ancho = ancho0 + (ancho1 - ancho0) * Math.pow(t, 0.8);
    for (let j = 0; j <= nv; j++) {
      const s = j / nv - 0.5;
      const onda = Math.sin(s * 11 + t * 6 + fase) * 0.045 * (0.3 + t);
      const q = p.clone().addScaledVector(lado, s * ancho).addScaledVector(normal, onda);
      pos.push(q.x, q.y, q.z);
      if (i < nu && j < nv) {
        const a = i * (nv + 1) + j;
        idx.push(a, a + 1, a + nv + 1, a + 1, a + nv + 2, a + nv + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const malla = new THREE.Mesh(geo, mat.gasa);
  malla.castShadow = true;
  return malla;
}

/** Telas quietas que marcan el volumen que ocuparán las simuladas. */
export function crearTelasProvisionales() {
  const g = new THREE.Group();
  g.name = 'telas';
  g.add(crearFaldaFija());
  g.add(
    // Haz que sube desde el antebrazo izquierdo
    cinta([v(0.6, 1.4, 0.1), v(0.68, 1.75, 0.05), v(0.85, 2.2, 0), v(1.05, 2.8, -0.05)], 0.05, 0.4, 0.8, 0.2),
    cinta([v(0.66, 1.41, 0.1), v(0.75, 1.8, 0), v(1.0, 2.2, -0.05), v(1.42, 2.28, -0.1)], 0.05, 0.42, 1.2, 0.5),
    cinta([v(0.72, 1.42, 0.12), v(0.84, 1.75, 0.1), v(1.05, 2.05, 0.1), v(1.36, 2.1, 0.15)], 0.04, 0.25, 1.5, 1.2),
    // Lado derecho
    cinta([v(-0.55, 1.42, 0.02), v(-0.68, 1.75, -0.05), v(-0.95, 2.05, -0.1), v(-1.6, 2.4, -0.1)], 0.08, 0.38, 1.4, 0.3),
    cinta([v(-0.6, 1.42, 0), v(-0.85, 1.4, -0.1), v(-1.2, 1.55, -0.2), v(-1.66, 1.4, -0.2)], 0.1, 0.32, 1, 0),
    // Paños grandes
    cinta([v(-0.2, 1.25, -0.08), v(-0.6, 1.15, -0.2), v(-1.0, 0.95, -0.3), v(-1.32, 0.85, -0.3)], 0.15, 0.75, 0.3, 0),
    cinta([v(-0.35, 1.38, -0.05), v(-0.5, 0.95, -0.15), v(-0.62, 0.5, -0.15), v(-0.6, 0.08, -0.1)], 0.12, 0.28, 0.3, 0),
    cinta([v(0.35, 1.38, -0.03), v(0.45, 1.0, -0.12), v(0.52, 0.6, -0.15), v(0.58, 0.12, -0.1)], 0.35, 0.5, 0.2, 0.1),
    // Velo
    cinta([v(0, 1.45, 0.12), v(0, 1.72, 0.1), v(-0.05, 1.76, -0.08), v(-0.25, 1.5, -0.2), v(-0.5, 1.42, -0.2)], 0.34, 0.45, 0, 0),
  );
  return g;
}
