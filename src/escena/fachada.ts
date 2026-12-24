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
  const materialMoldura = mat.moldura;
  // Se interrumpe detrás del balcón para no asomar por sus recuadros
  const geoMoldura = new THREE.LatheGeometry(perfil, 160, 0.13, Math.PI * 2 - 0.26).rotateX(Math.PI / 2);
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
  const fachada = new THREE.Mesh(new THREE.ExtrudeGeometry(muro, { depth: 0.6, bevelEnabled: false, curveSegments: 80 }), mat.muro);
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
      g.add(caja(Math.min(s * x0, s * x1), Math.max(s * x0, s * x1), yBase, y, zb, zf, mat.muro));
    }
    // Contrafuertes verticales que marcan el ritmo de la fachada
    for (let i = 0; i < 9; i++) {
      const x = s * (62 + i * 6.6);
      const alto = 7 - i * 2.6;
      g.add(caja(x - 1.6, x + 1.6, yBase, alto, -10, -1.5, mat.muro));
      g.add(caja(x - 0.7, x + 0.7, yBase, alto - 5, -2, 0.4, mat.muro));
      // Ventanas rasgadas entre contrafuertes
      if (i < 8) for (let k = 0; k < 3; k++) {
        const c = x + s * 3.3, base = yBase + 14 + k * 23;
        if (base + 17 < alto - 4) g.add(caja(c - 0.75, c + 0.75, base, base + 17, -6.4, -5.9, mat.ranura));
      }
    }
    // Hileras de huecos en la masa trasera
    for (let k = 0; k < 7; k++) {
      const x = s * (70 + k * 5.4);
      g.add(caja(x - 0.8, x + 0.8, 16, 28, -34.4, -33.9, mat.ranura));
    }
    for (let k = 0; k < 6; k++) {
      const x = s * (mitad + 14 + k * 12.5);
      g.add(caja(x - 3, x + 3, -52, -49, -20.4, -19.9, mat.ranura));
      g.add(caja(x - 3, x + 3, -66, -63, -20.4, -19.9, mat.ranura));
    }
  }
  g.add(caja(-54, 54, yBase, alto - 2, -110, -13.5, mat.muro));
  g.add(caja(-44, 44, alto, alto + 16, -100, -18, mat.muro));
  g.add(caja(-28, 28, alto + 16, alto + 34, -85, -26, mat.muro));
  for (let k = -5; k <= 5; k++) g.add(caja(k * 4.4 - 0.7, k * 4.4 + 0.7, alto + 20, alto + 30, -26.4, -25.9, mat.ranura));
  for (let k = -9; k <= 9; k++) if (k) g.add(caja(k * 4.4 - 0.5, k * 4.4 + 0.5, alto + 4, alto + 11, -18.4, -17.9, mat.ranura));
  // Zócalo en talud sobre la plaza
  g.add(caja(-76, 76, yBase, yBase + 14, -8, 16, mat.muro));
  g.add(caja(-68, 68, yBase, yBase + 26, -8, 8, mat.muro));
  // Escalinata y losas del zócalo
  for (let k = 0; k < 9; k++) g.add(caja(-30 + k * 0.6, 30 - k * 0.6, yBase, yBase + 1.5 * (k + 1), 16, 31 - k * 1.6, mat.muro));
  for (let k = -7; k <= 7; k++) g.add(caja(k * 9 - 2.6, k * 9 + 2.6, yBase + 17.5, yBase + 22.5, 7.8, 8.3, mat.ranura));
  return g;
}

/** Ranura vertical que sigue la curva del cuenco, con marcos y paneles laterales. */
function crearRanura() {
  const g = new THREE.Group();
  const c = M.concavidad;
  const tira = (x0: number, x1: number, yMin: number, yMax: number, saliente: number, m: THREE.Material) => {
    const pos: number[] = [];
    const idx: number[] = [];
    const n = 96;
    const pared = (x: number, y: number) => -c.profundidad * Math.sqrt(Math.max(0, 1 - (x * x + y * y) / (c.radio * c.radio)));
    // Sección en U: canto, frente y canto, para que el marco tenga grueso
    const seccion: [number, number][] = [[x0, -0.3], [x0, saliente], [x1, saliente], [x1, -0.3]];
    for (let i = 0; i <= n; i++) {
      const y = yMin + ((yMax - yMin) * i) / n;
      const fondo = pared(0, y);
      // El saliente se mide perpendicular a la pared, que abajo es casi horizontal
      const ny = -y / c.radio ** 2, nz = -fondo / c.profundidad ** 2, l = Math.hypot(ny, nz);
      for (const [x, d] of seccion) pos.push(x, y + (ny / l) * d, fondo + (nz / l) * d);
      if (i < n) for (let k = 0; k < 3; k++) {
        const a = i * 4 + k;
        idx.push(a, a + 1, a + 4, a + 1, a + 5, a + 4);
      }
    }
    // Tapas de los dos extremos
    for (const i of [0, n]) {
      const t = pos.length / 3;
      pos.push(...pos.slice(i * 12, i * 12 + 12));
      idx.push(...(i ? [t, t + 3, t + 2, t, t + 2, t + 1] : [t, t + 1, t + 2, t, t + 2, t + 3]));
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const malla = new THREE.Mesh(geo, m);
    malla.receiveShadow = malla.castShadow = true;
    return malla;
  };
  // Acaba en un umbral que, de frente, queda detrás del balcón
  const abajo = -c.radio * 0.935;
  const marco = mat.marcoRanura;
  g.add(tira(-0.5, 0.5, abajo, 0.15, 0.06, mat.ranura));
  g.add(tira(-0.8, 0.8, abajo - 0.3, abajo, 0.5, marco)); // umbral
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const a = s * (0.5 + i * 0.1);
      g.add(tira(Math.min(a, a + s * 0.09), Math.max(a, a + s * 0.09), abajo - i * 0.12, 1.2 + i * 0.1, [0.24, 0.36, 0.48][i], marco));
    }
    g.add(tira(Math.min(s * 0.8, s * 1.45), Math.max(s * 0.8, s * 1.45), abajo, -3.4, 0.2, marco));
  }
  g.position.set(0, c.centroY, c.bordeZ);
  return g;
}
