import * as THREE from 'three/webgpu';
import { M } from './medidas';
import { mat } from './materiales';
import { caja } from './plataforma';

/** Fachada con la gran concavidad circular, su moldura y la ranura vertical. */
export function crearFachada() {
  const g = new THREE.Group();
  g.name = 'fachada';
  const c = M.concavidad;
  const yBase = M.plaza.y;

  // Cuenco: medio elipsoide abierto hacia la plaza
  const cuenco = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 48, 0, Math.PI * 2, 0, Math.PI / 2), mat.concavidad);
  cuenco.geometry.rotateX(-Math.PI / 2);
  cuenco.geometry.scale(c.radio, c.radio, c.profundidad);
  cuenco.position.set(0, c.centroY, c.bordeZ);
  cuenco.receiveShadow = cuenco.castShadow = true;
  g.add(cuenco);

  // Moldura escalonada alrededor del borde
  const perfil: THREE.Vector2[] = [new THREE.Vector2(c.radio, 0), new THREE.Vector2(c.radio, 0.45), new THREE.Vector2(c.radio + 0.16, 0.45)];
  for (let i = 0; i < 5; i++) {
    const r = c.radio + 0.16 + i * 0.09;
    perfil.push(new THREE.Vector2(r, 0.36 - i * 0.09), new THREE.Vector2(r + 0.09, 0.36 - i * 0.09));
  }
  const materialMoldura = mat.piedraClara.clone();
  materialMoldura.side = THREE.DoubleSide;
  materialMoldura.flatShading = true; // aristas vivas
  const geoMoldura = new THREE.LatheGeometry(perfil, 160).rotateX(Math.PI / 2);
  const moldura = new THREE.Mesh(geoMoldura, materialMoldura);
  moldura.position.copy(cuenco.position);
  moldura.castShadow = moldura.receiveShadow = true;
  g.add(moldura);

  // Muro de la fachada, con el hueco circular
  const { mitad, alto } = M.palacio;
  const muro = new THREE.Shape([
    new THREE.Vector2(-60, yBase), new THREE.Vector2(60, yBase),
    new THREE.Vector2(52, alto), new THREE.Vector2(-52, alto),
  ]);
  const hueco = new THREE.Path();
  hueco.absarc(0, c.centroY, c.radio + 0.5, 0, Math.PI * 2, true);
  muro.holes.push(hueco);
  const fachada = new THREE.Mesh(new THREE.ExtrudeGeometry(muro, { depth: 0.6, bevelEnabled: false, curveSegments: 80 }), mat.piedraClara);
  fachada.position.z = c.bordeZ - 0.62;
  fachada.castShadow = fachada.receiveShadow = true;
  g.add(fachada);

  g.add(crearRanura());

  // Suelo del interior, a la altura del balcón
  const suelo = new THREE.Mesh(new THREE.CircleGeometry(1, 48, 0, Math.PI), mat.piedraMedia);
  suelo.geometry.rotateX(-Math.PI / 2); // semicírculo: solo hacia el interior
  suelo.scale.set(1.9, 1, 3.5);
  suelo.position.set(0, M.plataforma.suelo + 0.02, c.bordeZ + 0.3);
  suelo.receiveShadow = true;
  g.add(suelo);

  // --- Propuesta: masa del palacio alrededor de la fachada ---
  // Anillos en relieve que prolongan la aureola y se leen desde la plaza
  for (const [r, grosor] of [[12, 1], [17, 1.6], [24, 2.4], [33, 3.2]]) {
    const anillo = new THREE.Mesh(
      new THREE.LatheGeometry([
        new THREE.Vector2(r, -0.3), new THREE.Vector2(r, grosor), new THREE.Vector2(r + grosor, grosor), new THREE.Vector2(r + grosor, -0.3),
      ], 160).rotateX(Math.PI / 2),
      materialMoldura,
    );
    anillo.position.copy(cuenco.position);
    anillo.castShadow = anillo.receiveShadow = true;
    g.add(anillo);
  }

  const cuerpos: [number, number, number, number, number][] = [
    // x0, x1, altura, frente, fondo
    [56, mitad, 10, -6, -120],
    [mitad, mitad + 90, -28, -20, -150],
    [66, mitad - 14, 34, -34, -130],
  ];
  for (const s of [-1, 1]) {
    for (const [x0, x1, y, zf, zb] of cuerpos) {
      g.add(caja(Math.min(s * x0, s * x1), Math.max(s * x0, s * x1), yBase, y, zb, zf, mat.losa));
    }
    // Contrafuertes verticales que marcan el ritmo de la fachada
    for (let i = 0; i < 5; i++) {
      const x = s * (66 + i * 11);
      g.add(caja(x - 2.2, x + 2.2, yBase, 4 - i * 4, -10, -1, mat.piedraClara));
    }
  }
  g.add(caja(-54, 54, yBase, alto - 2, -110, -13.5, mat.losa));
  g.add(caja(-44, 44, alto, alto + 16, -100, -18, mat.losa));
  g.add(caja(-28, 28, alto + 16, alto + 34, -85, -26, mat.piedraMedia));
  // Zócalo en talud sobre la plaza
  g.add(caja(-76, 76, yBase, yBase + 14, -8, 16, mat.piedraMedia));
  g.add(caja(-68, 68, yBase, yBase + 26, -8, 8, mat.piedraClara));
  return g;
}

/** Ranura vertical que sigue la curva del cuenco, con marcos y paneles laterales. */
function crearRanura() {
  const g = new THREE.Group();
  const c = M.concavidad;
  const tira = (x0: number, x1: number, yMin: number, yMax: number, saliente: number, m: THREE.Material) => {
    const pos: number[] = [];
    const idx: number[] = [];
    const n = 64;
    for (let i = 0; i <= n; i++) {
      const y = yMin + ((yMax - yMin) * i) / n;
      for (const x of [x0, x1]) {
        const q = Math.max(0, 1 - (x * x + y * y) / (c.radio * c.radio));
        pos.push(x, y, -c.profundidad * Math.sqrt(q) + saliente);
      }
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const malla = new THREE.Mesh(geo, m);
    malla.receiveShadow = true;
    return malla;
  };
  const abajo = -c.radio * 0.98;
  const marco = mat.marcoRanura.clone();
  marco.side = THREE.DoubleSide;
  g.add(tira(-0.5, 0.5, abajo, 0.15, 0.22, mat.ranura));
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const a = s * (0.5 + i * 0.1);
      g.add(tira(Math.min(a, a + s * 0.09), Math.max(a, a + s * 0.09), abajo, 1.2, 0.34 - i * 0.07, marco));
    }
    g.add(tira(Math.min(s * 0.8, s * 1.45), Math.max(s * 0.8, s * 1.45), abajo, -3.4, 0.12, marco));
  }
  g.position.set(0, c.centroY, c.bordeZ);
  return g;
}
