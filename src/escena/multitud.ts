import * as THREE from 'three/webgpu';
import {
  attribute, cos, float, fract, max, mix, mx_noise_float, positionGeometry, normalGeometry, sin, smoothstep, time, transformNormalToView, uniform, varying, vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { M, semianchoPlaza } from './medidas';
import { azar } from './azar';
import { filtrarSombra } from './materiales';
import { sombraLejana } from './sombraLejana';

/** Tamaño de cada bloque de público; cada uno elige su nivel de detalle. */
const BLOQUE = 80;
/** Distancia a la cámara hasta la que se usa cada nivel. El último no tiene límite. */
const NIVELES = [90, 700, Infinity];

const TOGAS = [0xc45f22, 0xd27a32, 0xb24c1a, 0xdc944a, 0xcf8442, 0xa3532a, 0xe3b27a];

/** `parte`: 0 toga, 1 cabeza, 2 sombra en el suelo. */
function marcar(geo: THREE.BufferGeometry, parte: number) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.setAttribute('parte', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(parte), 1));
  return g;
}

/** Sombra arrojada: x es el ancho y z el avance desde los pies, de 0 a 1. */
function sombra(lados: number) {
  const pos: number[] = [], nor: number[] = [];
  const borde = (k: number): [number, number] => {
    const a = (k / lados) * Math.PI * 2;
    return [Math.sin(a) * 0.27, 0.5 - Math.cos(a) * 0.55];
  };
  for (let k = 0; k < lados; k++) {
    const [x0, z0] = borde(k), [x1, z1] = borde(k + 1);
    pos.push(0, 0, 0.5, x0, 0, z0, x1, 0, z1);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('parte', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(2), 1));
  return g;
}

/** Persona con toga y capucha, mirando hacia el palacio (-Z). */
function persona(nivel: number): THREE.BufferGeometry {
  if (nivel === 2) {
    const cono = marcar(new THREE.CylinderGeometry(0.2, 0.34, 1.42, 4, 1, true).translate(0, 0.71, 0), 0);
    const cabeza = marcar(new THREE.TetrahedronGeometry(0.2).translate(0, 1.55, 0), 1);
    return mergeGeometries([cono, cabeza, sombra(3)])!;
  }
  const lados = nivel === 0 ? 14 : 6;
  const perfil = (nivel === 0
    ? [[0.37, 0], [0.34, 0.25], [0.27, 0.7], [0.235, 1.0], [0.25, 1.2], [0.235, 1.36], [0.15, 1.44], [0.075, 1.5]]
    : [[0.36, 0], [0.25, 0.9], [0.24, 1.34], [0.07, 1.48]]).map(([r, h]) => new THREE.Vector2(r, h));
  const toga = new THREE.LatheGeometry(perfil, lados);
  const p = toga.attributes.position;
  for (let i = 0; i < p.count; i++) {
    // Hombros anchos y pliegues en el bajo
    const h = p.getY(i), a = Math.atan2(p.getX(i), p.getZ(i));
    const pliegue = nivel === 0 ? 1 + 0.09 * Math.cos(a * 7) * Math.max(0, 1 - h) : 1;
    p.setX(i, p.getX(i) * pliegue * (h > 1 && h < 1.42 ? 1.12 : 1));
    p.setZ(i, p.getZ(i) * pliegue * (h > 0.9 ? 0.74 : 0.9));
  }
  toga.computeVertexNormals();
  const cabeza = new THREE.IcosahedronGeometry(0.125, nivel === 0 ? 2 : 0).scale(0.92, 1.2, 1).translate(0, 1.6, -0.01);
  const partes = [marcar(toga, 0), marcar(cabeza, 1)];
  if (nivel === 0) {
    // Mangas caídas a los lados
    for (const s of [-1, 1]) {
      const manga = new THREE.CylinderGeometry(0.055, 0.085, 0.62, 7, 1, true).rotateZ(s * 0.13).translate(s * 0.29, 1.03, -0.03);
      partes.push(marcar(manga, 0));
    }
  }
  return mergeGeometries([...partes, sombra(nivel === 0 ? 14 : 6)])!;
}

export function crearMultitud(densidad = 1) {
  const p = M.plaza;
  const rnd = azar(3);
  const fin = p.contorno[p.contorno.length - 1][0] - 20;
  const bloques = new Map<string, number[]>();
  let personas = 0;
  for (let z = p.inicioZ; z < fin;) {
    // La separación crece con la distancia al balcón, donde ya no se distinguen individuos
    const paso = (1.62 + Math.max(0, z - 420) * 0.0011) / Math.sqrt(densidad);
    z += paso;
    if (p.pasillosZ.some((c) => Math.abs(z - c) < p.pasilloAncho * 0.9)) continue;
    const ancho = semianchoPlaza(z) - 5;
    for (let x = -ancho; x <= ancho; x += paso) {
      if (Math.abs(Math.abs(x) - p.pasilloX) < p.pasilloAncho / 2) continue;
      if (rnd() < 0.05) continue;
      const px = x + (rnd() - 0.5) * 1.05, pz = z + (rnd() - 0.5) * 1.05;
      const clave = `${Math.floor(px / BLOQUE)},${Math.floor(pz / BLOQUE)}`;
      if (!bloques.has(clave)) bloques.set(clave, []);
      // Lejos cada figura engorda un poco para compensar que hay menos
      bloques.get(clave)!.push(px, pz, 1 + Math.max(0, z - 420) * 0.0008, rnd());
      personas++;
    }
  }

  const haciaSol = uniform(new THREE.Vector3(0, 1, 0));
  const moldes = NIVELES.map((_, i) => persona(i));
  const grupo = new THREE.Group();
  grupo.name = 'multitud';
  const lista: { centro: THREE.Vector3; mallas: THREE.Mesh[] }[] = [];
  const material = crearMaterial(haciaSol);
  for (const datos of bloques.values()) {
    const atributo = new THREE.InstancedBufferAttribute(new Float32Array(datos), 4);
    const n = datos.length / 4;
    const caja = new THREE.Box3();
    for (let i = 0; i < n; i++) caja.expandByPoint(new THREE.Vector3(datos[i * 4], p.y, datos[i * 4 + 1]));
    caja.expandByScalar(2);
    const esfera = caja.getBoundingSphere(new THREE.Sphere());
    const mallas = moldes.map((molde) => {
      const geo = new THREE.InstancedBufferGeometry();
      for (const k of ['position', 'normal', 'parte']) geo.setAttribute(k, molde.attributes[k]);
      geo.setAttribute('persona', atributo);
      geo.instanceCount = n;
      geo.boundingSphere = esfera;
      const malla = new THREE.Mesh(geo, material);
      malla.receiveShadow = true;
      malla.visible = false;
      grupo.add(malla);
      return malla;
    });
    lista.push({ centro: esfera.center, mallas });
  }

  /** Elige el detalle de cada bloque según lo cerca que esté la cámara. */
  function ajustarDetalle(camara: THREE.Vector3) {
    for (const { centro, mallas } of lista) {
      const d = Math.hypot(Math.max(0, Math.abs(camara.x - centro.x) - BLOQUE / 2), Math.max(0, Math.abs(camara.z - centro.z) - BLOQUE / 2), camara.y - p.y);
      const nivel = NIVELES.findIndex((tope) => d < tope);
      mallas.forEach((m, i) => { m.visible = i === nivel; });
    }
  }
  return { grupo, personas, haciaSol: haciaSol.value, ajustarDetalle };
}

function crearMaterial(haciaSol: THREE.UniformNode<'vec3', THREE.Vector3>) {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  const quien = attribute<'vec4'>('persona', 'vec4'); // x, z, tamaño, azar
  const parte = attribute<'float'>('parte', 'float');
  const q = positionGeometry;
  const azarDe = (n: number) => fract(sin(quien.w.mul(n).add(quien.x.mul(0.37))).mul(43758.5453));
  const talla = azarDe(91.7).mul(0.16).add(0.92);
  const giro = azarDe(17.3).sub(0.5).mul(0.9);
  const c = cos(giro), s = sin(giro);
  const girar = (a: THREE.Node<'vec3'>) => vec3(a.x.mul(c).add(a.z.mul(s)), a.y, a.z.mul(c).sub(a.x.mul(s)));

  // Vaivén lento, con ondas que recorren la plaza
  const h = q.y.div(1.6);
  const onda = sin(time.mul(0.9).add(quien.x.mul(0.05)).add(quien.y.mul(0.08))).mul(0.03).add(sin(time.mul(1.6).add(quien.w.mul(40))).mul(0.018));
  const cuerpo = girar(q.mul(vec3(quien.z, talla, quien.z))).add(vec3(onda.mul(h.mul(h)), 0, onda.mul(h.mul(h)).mul(0.5)));

  // La sombra se estira en sentido contrario al sol; se alza un poco para no mezclarse con el suelo
  const plano = haciaSol.xz.negate().div(max(haciaSol.y, 0.15));
  const largo = q.z.mul(1.62).mul(talla);
  const lado = haciaSol.xz.normalize();
  const enSuelo = vec3(plano.x.mul(largo).add(lado.y.mul(q.x).mul(quien.z)), 0.06, plano.y.mul(largo).sub(lado.x.mul(q.x).mul(quien.z)));
  const esSombra = parte.greaterThan(1.5);
  m.positionNode = esSombra.select(enSuelo, cuerpo).add(vec3(quien.x, M.plaza.y, quien.y));
  m.normalNode = transformNormalToView(varying(esSombra.select(vec3(0, 1, 0), girar(normalGeometry))));

  // Color de toga por persona
  const tono = azarDe(53.9).mul(TOGAS.length);
  let toga: THREE.Node<'vec3'> = vec3(0);
  TOGAS.forEach((hex, i) => {
    const k = new THREE.Color(hex);
    toga = toga.add(vec3(k.r, k.g, k.b).mul(float(tono.greaterThanEqual(i)).mul(float(tono.lessThan(i + 1)))));
  });
  const claro = float(azarDe(29.1).greaterThan(0.95));
  toga = mix(toga, vec3(0.78, 0.68, 0.52), claro).mul(azarDe(71.3).mul(0.45).add(1.0));
  // La mitad lleva capucha del mismo tejido; el resto, la cabeza descubierta
  const conCapucha = float(azarDe(37.7).lessThan(0.55));
  const piel = mix(vec3(0.24, 0.12, 0.07), vec3(0.56, 0.33, 0.22), azarDe(11.9));
  const cabello = mix(vec3(0.02, 0.013, 0.01), vec3(0.1, 0.055, 0.03), azarDe(83.1).pow(2));
  const nuca = smoothstep(-0.06, -0.02, q.z).max(smoothstep(1.68, 1.71, q.y));
  const cabeza = mix(mix(piel, cabello, nuca), toga.mul(1.12), conCapucha);
  // El color se decide por vértice: es el mismo en toda la persona y así no hay ruido al interpolar
  const pliegue = mx_noise_float(q.mul(vec3(13, 2.2, 13)).add(varying(azarDe(63.7)).mul(30))).mul(0.32).add(1);
  const base = varying(parte.greaterThan(0.5).select(cabeza, toga)).mul(pliegue);
  // Entre la gente apenas entra luz: el cuerpo se oscurece hacia los pies
  const hueco = smoothstep(0.15, 1.35, q.y).mul(0.74).add(0.26);
  m.colorNode = esSombra.select(vec3(0.2, 0.145, 0.085), base.mul(hueco));
  m.aoNode = esSombra.select(float(0.8), hueco);
  const pies = varying(vec3(quien.x, M.plaza.y + 1, quien.y));
  filtrarSombra(m, (cercana) => cercana.mul(sombraLejana(pies)));
  return m;
}
