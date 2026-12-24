import * as THREE from 'three/webgpu';
import { M } from './medidas';
import { mat } from './materiales';

export function caja(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, m: THREE.Material) {
  const malla = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), m);
  malla.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  malla.castShadow = malla.receiveShadow = true;
  return malla;
}

/**
 * Panel con recuadro escalonado hacia dentro, como los de la referencia.
 * `sentido` es +1 si mira a la plaza y -1 si mira a la mujer.
 */
function panelEscalonado(x0: number, x1: number, y0: number, y1: number, zCara: number, sentido: 1 | -1, saltos: number[]) {
  const g = new THREE.Group();
  const fondo = 0.03;
  let [a, b, d] = [x0, x1, y1];
  const c = y0; // el recuadro llega hasta abajo
  saltos.forEach((margen, i) => {
    // El contorno exterior no cambia; solo se estrecha el hueco.
    const forma = new THREE.Shape([
      new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y0), new THREE.Vector2(x1, y1), new THREE.Vector2(x0, y1),
    ]);
    a += margen; b -= margen; d -= margen;
    forma.holes.push(new THREE.Path([
      new THREE.Vector2(a, c), new THREE.Vector2(a, d), new THREE.Vector2(b, d), new THREE.Vector2(b, c),
    ]));
    const geo = new THREE.ExtrudeGeometry(forma, { depth: fondo, bevelEnabled: false });
    // Cuanto más hondo está el escalón, menos cielo ve
    const pos = geo.attributes.position, nor = geo.attributes.normal;
    const ao = new Float32Array(pos.count).map((_, k) => {
      const igual = (a: number, b: number) => Math.abs(a - b) < 1e-4;
      const exterior = igual(pos.getX(k), x0) || igual(pos.getX(k), x1) || igual(pos.getY(k), y1);
      if (Math.abs(nor.getZ(k)) > 0.5) return exterior ? Math.max(0.55, 1 - i * 0.1) : Math.max(0.5, 0.95 - i * 0.1);
      return exterior ? 1 : 0.42;
    });
    geo.setAttribute('ao', new THREE.BufferAttribute(ao, 1));
    const marco = new THREE.Mesh(geo, mat.piedraClara);
    marco.position.z = sentido > 0 ? zCara - fondo * (i + 1) : zCara + fondo * i;
    marco.castShadow = marco.receiveShadow = true;
    g.add(marco);
  });
  return g;
}

export function crearPlataforma() {
  const g = new THREE.Group();
  g.name = 'plataforma';
  const p = M.plataforma;
  const saltosBloque = [0.045, 0.035, 0.035, 0.035];
  const saltosCentro = [0.06, 0.04, 0.04, 0.04, 0.17, 0.04, 0.04];
  const hueco = saltosBloque.length * 0.03;

  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -p.bloqueExterior : p.bloqueInterior;
    const x1 = s < 0 ? -p.bloqueInterior : p.bloqueExterior;
    // Núcleo del bloque, retranqueado para dejar sitio a los recuadros
    g.add(caja(x0, x1, p.base, p.bloqueAlto, p.bloqueFondo + hueco, p.bloqueFrente - hueco, mat.piedraClara));
    g.add(panelEscalonado(x0, x1, p.base, p.bloqueAlto, p.bloqueFrente, 1, saltosBloque));
    g.add(panelEscalonado(x0, x1, p.suelo, p.bloqueAlto, p.bloqueFondo, -1, saltosBloque));

    // Muretes que se abren hacia atrás desde cada bloque
    const murete = caja(-0.16, 0.16, p.suelo, 0.0, -1.6, 0, mat.piedraMedia);
    const pivote = new THREE.Group();
    pivote.position.set(s * 1.1, 0, p.bloqueFondo);
    pivote.rotation.y = -s * 0.42;
    pivote.add(murete);
    g.add(pivote);
  }

  g.add(caja(-p.bloqueInterior, p.bloqueInterior, p.base, p.centroAlto, p.centroFondo + 0.09, p.centroFrente - 0.21, mat.piedraClara));
  g.add(panelEscalonado(-p.bloqueInterior, p.bloqueInterior, p.base, p.centroAlto, p.centroFrente, 1, saltosCentro));
  g.add(panelEscalonado(-p.bloqueInterior, p.bloqueInterior, p.suelo, p.centroAlto, p.centroFondo, -1, saltosCentro.slice(0, 3)));

  // Peldaño sobre el que está la mujer
  g.add(caja(-p.peldanoMitad, p.peldanoMitad, p.suelo, 0, p.peldanoFondo, p.centroFondo, mat.piedraMedia));
  return g;
}
