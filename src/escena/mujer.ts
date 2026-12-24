import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, cameraPosition, clamp, cross, dot, float, length, max, mix, mx_fractal_noise_float, mx_noise_float, normalize,
  normalGeometry, normalView, positionGeometry, positionLocal, positionWorld, pow, select, sin, smoothstep, sqrt, step, time, transformNormalToView, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import { CUERPO, cargarFigura } from './figura';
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

function materialPiel(haciaSol: THREE.UniformNode<'vec3', THREE.Vector3>, pose: Pose) {
  const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.52, clearcoat: 0.12, clearcoatRoughness: 0.5 });
  const zonas = attribute<'vec4'>('zonas', 'vec4'); // labios, uñas, párpados, pelo
  const p = positionGeometry;
  const cuerpo = pose.nodos();
  m.positionNode = cuerpo.posicion;
  const manchas = mx_fractal_noise_float(p.mul(38), 3).mul(0.5).add(0.5);
  const poro = mx_noise_float(p.mul(900));
  const base = mix(vec3(0.47, 0.285, 0.195), vec3(0.56, 0.35, 0.25), manchas);
  // Más sangre en mejillas, nariz, nudillos y yemas
  const mejilla = smoothstep(0.035, 0.0, length(vec3(abs(p.x).sub(0.043), p.y.sub(1.588), p.z.sub(0.02)))).mul(0.22);
  const dedos = smoothstep(0.68, 0.76, abs(p.x)).mul(0.22);
  let c: THREE.Node<'vec3'> = mix(base, vec3(0.56, 0.21, 0.15), max(mejilla, dedos));
  c = mix(c, vec3(0.40, 0.13, 0.11), zonas.x.mul(0.85));
  c = mix(c, vec3(0.62, 0.38, 0.31), zonas.y.mul(0.7));
  c = mix(c, vec3(0.30, 0.15, 0.11), zonas.z.mul(0.45));
  c = mix(c, vec3(0.022, 0.012, 0.008), smoothstep(0.1, 0.8, zonas.w));
  // Cejas: un arco dibujado pelo a pelo sobre el ojo
  const xc = abs(p.x), ejeCabeza = vec3(0, 0.9085, -0.4178);
  const alto = dot(p, ejeCabeza).sub(dot(vec3(0, 1.6168, 0.0039), ejeCabeza));
  const arco = float(0.0215).add(sin(smoothstep(0.008, 0.05, xc).mul(2.4)).mul(0.0048));
  const grosor = float(0.0035).mul(smoothstep(0.006, 0.018, xc)).mul(smoothstep(0.054, 0.03, xc)).max(0.0003);
  const pelillo = mx_noise_float(vec2(xc.mul(1500).add(alto.mul(900)), alto.mul(260))).mul(0.6).add(0.95);
  const ceja = smoothstep(1.25, 0.35, abs(alto.sub(arco)).div(grosor)).mul(smoothstep(0.008, 0.013, xc)).mul(smoothstep(0.052, 0.045, xc)).mul(step(-0.03, p.z)).mul(pelillo);
  c = mix(c, vec3(0.045, 0.024, 0.016), ceja.clamp(0, 0.85));
  m.colorNode = c.mul(poro.mul(0.05).add(1));
  m.roughnessNode = float(0.52).sub(zonas.x.mul(0.14)).sub(zonas.y.mul(0.2)).add(zonas.w.mul(0.48));
  m.clearcoatNode = zonas.w.oneMinus().mul(0.12);
  m.specularIntensityNode = zonas.w.mul(-0.9).add(1);
  m.normalNode = relieve(cuerpo, (q) => mx_noise_float(q.mul(1100)).mul(0.00003).add(mx_noise_float(q.mul(260)).mul(0.00007)), 0.0004);
  // La luz que se difunde bajo la piel tiñe de rojo el borde de la sombra
  const nl = dot(normalView, haciaSol.transformDirection(THREE.TSL.cameraViewMatrix));
  const borde = smoothstep(-0.35, 0.05, nl).mul(smoothstep(0.5, 0.0, nl));
  m.emissiveNode = c.mul(vec3(0.28, 0.06, 0.025)).mul(borde).mul(zonas.w.oneMinus());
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

function materialPelo(haciaSol: THREE.UniformNode<'vec3', THREE.Vector3>, soplo: THREE.UniformNode<'vec3', THREE.Vector3>, pose: Pose) {
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 1 });
  const h = attribute<'vec4'>('hebra', 'vec4');
  // Las raíces siguen a la cabeza y las puntas descansan en la espalda
  const cabeza = pose.nodoCabeza();
  const sigue = smoothstep(1.3, 1.56, positionGeometry.y);
  const tangente = attribute<'vec3'>('tangente', 'vec3');
  const t = normalize(mix(tangente, cabeza.mul(vec4(tangente, 0)).xyz, sigue));
  const centro = mix(positionGeometry, cabeza.mul(vec4(positionGeometry, 1)).xyz, sigue);
  // Las puntas se mecen con el viento
  const vaiven = sin(time.mul(1.7).add(h.z.mul(2.2)).add(centro.y.mul(9))).mul(0.5).add(sin(time.mul(2.9).add(centro.x.mul(20))).mul(0.3));
  const mecido = centro.add(soplo.mul(vaiven.add(0.7)).mul(h.y.pow(2.2)).mul(0.012));
  const vista = cameraPosition.sub(mecido);
  const lado = normalize(cross(t, vista));
  const grueso = float(0.00042).mul(h.y.mul(0.65).oneMinus()).mul(h.z.mul(0.7).add(0.65));
  // De lejos, una hebra nunca baja de medio píxel: así no parpadea
  const minimo = length(vista).mul(0.00011);
  m.positionNode = mecido.add(lado.mul(h.x).mul(max(grueso, minimo)));
  const tv = varying(t), hv = varying(h);
  const color = mix(vec3(0.012, 0.0075, 0.0062), vec3(0.042, 0.025, 0.018), hv.z.mul(0.7).add(hv.y.mul(0.3)));
  // Brillo de Kajiya-Kay: dos reflejos a lo largo de la hebra
  const l = haciaSol, vis = normalize(cameraPosition.sub(positionWorld)), T = normalize(tv);
  const medio = normalize(l.add(vis));
  const senoTL = sqrt(max(dot(T, l).pow(2).oneMinus(), 0));
  const th = dot(T, medio).add(hv.z.sub(0.5).mul(0.12));
  const th2 = th.add(0.11);
  const brillo = pow(sqrt(max(th.mul(th).oneMinus(), 0)), 220).mul(0.55).add(pow(sqrt(max(th2.mul(th2).oneMinus(), 0)), 38).mul(0.16));
  // Sombra de la propia melena: la cara de la cabeza que mira al sol recibe la luz
  const eje = vec3(0, 0, -0.055);
  const afuera = normalize(vec3(positionWorld.x, positionWorld.y.sub(1.6).max(0), positionWorld.z).sub(eje));
  const luz = smoothstep(-0.25, 0.7, dot(afuera, l));
  const raices = smoothstep(0, 0.12, hv.y).mul(0.5).add(0.5);
  m.colorNode = vec3(0);
  m.emissiveNode = color.mul(senoTL.mul(luz).mul(2.6).add(0.55)).add(vec3(1, 0.86, 0.7).mul(brillo).mul(luz).mul(0.5)).mul(raices).mul(hv.w.mul(0.95).add(0.12));
  return m;
}

function ojo(lado: 'izq' | 'der') {
  const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 0.6, specularIntensity: 0.3, clearcoat: 0.35, clearcoatRoughness: 0.03 });
  const a = dot(normalize(positionLocal), vec3(0, 0, 1));
  const iris = smoothstep(0.84, 0.862, a), pupila = smoothstep(0.977, 0.982, a);
  const fibras = mx_noise_float(positionLocal.mul(2600)).mul(0.35).add(0.8);
  // El párpado da sombra a la parte alta del globo
  const sombra = smoothstep(0.55, -0.1, normalize(positionLocal).y).mul(0.75).add(0.25);
  m.colorNode = mix(mix(vec3(0.42, 0.36, 0.33), vec3(0.075, 0.04, 0.022).mul(fibras), iris), vec3(0.002), pupila).mul(sombra);
  const malla = new THREE.Mesh(new THREE.SphereGeometry(0.0121, 32, 24), m);
  malla.position.fromArray(CUERPO.ojo[lado]);
  malla.quaternion.setFromUnitVectors(v(0, 0, 1), v(...CUERPO.mirada).normalize());
  return malla;
}

/** La mujer con el corpiño, sin la falda ni las telas, que se simulan aparte. */
export async function crearMujer() {
  const figura = await cargarFigura();
  const haciaSol = uniform(new THREE.Vector3(0, 1, 0));
  const soplo = uniform(new THREE.Vector3());
  const g = new THREE.Group();
  g.name = 'mujer';
  const pose = new Pose(figura.esqueleto);
  const piel = new THREE.Mesh(figura.piel, materialPiel(haciaSol, pose));
  const vestido = new THREE.Mesh(figura.vestido, materialCorpino(haciaSol, pose));
  const pelo = new THREE.Mesh(figura.pelo, materialPelo(haciaSol, soplo, pose));
  for (const m of [piel, vestido, pelo]) {
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false; // se mueven en el sombreador
  }
  const ojos = new THREE.Group();
  ojos.matrixAutoUpdate = false;
  ojos.add(ojo('izq'), ojo('der'));
  g.add(piel, vestido, pelo, ojos);
  return {
    grupo: g, haciaSol: haciaSol.value, soplo: soplo.value, pose, mallas: [figura.piel, figura.vestido],
    actualizar() {
      pose.actualizar();
      ojos.matrix.copy(pose.desdeAlzada[pose.hueso('head')]);
      ojos.matrixWorldNeedsUpdate = true;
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
