import * as THREE from 'three/webgpu';
import { M } from './medidas';
import { mat } from './materiales';
import { caja } from './plataforma';
import { azar } from './azar';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/**
 * Explanada, gradas de losas inclinadas y horizonte.
 * `volumenes` son las piezas que proyectan sombra a lo lejos.
 */
export function crearPlaza() {
  const g = new THREE.Group();
  g.name = 'plaza';
  const y = M.plaza.y;

  const suelo = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), mat.suelo);
  suelo.rotation.x = -Math.PI / 2;
  suelo.position.y = y;
  g.add(suelo);

  const listas = new Map<THREE.Material, THREE.Matrix4[]>([[mat.losa, []], [mat.viga, []], [mat.losaOscura, []], [mat.hueco, []]]);
  const rnd = azar(7);
  const c = M.plaza.contorno;
  const INCLINACION = 0.27, FONDO = 100, ALTO_FILA = 33;
  for (const s of [-1, 1]) {
    for (let i = 1; i < c.length; i++) {
      const a = v(s * c[i - 1][1], y, c[i - 1][0]);
      const b = v(s * c[i][1], y, c[i][0]);
      const largo = a.distanceTo(b);
      const u = b.clone().sub(a).normalize();
      const fuera = v(u.z, 0, -u.x).multiplyScalar(s);
      const nLosas = Math.max(2, Math.round(largo / 135));
      const paso = largo / nLosas;
      for (let fila = 0; fila < 3; fila++) {
        // Marco de la pendiente: x a lo largo, z cuesta arriba, y hacia fuera de la losa
        const pendiente = fuera.clone().multiplyScalar(Math.cos(INCLINACION)).addScaledVector(v(0, 1, 0), Math.sin(INCLINACION));
        const normal = v(0, 1, 0).multiplyScalar(Math.cos(INCLINACION)).addScaledVector(fuera, -Math.sin(INCLINACION));
        const ejeX = new THREE.Vector3().crossVectors(normal, pendiente);
        const base = new THREE.Matrix4().makeBasis(ejeX, normal, pendiente);
        const origen = a.clone().addScaledVector(fuera, 5 + fila * 116).setY(y + fila * ALTO_FILA + 2);
        const inclinada = (m: THREE.Material, long: number, alt: number, sub: number, tamano: [number, number, number]) => {
          const p = origen.clone().addScaledVector(u, long).addScaledVector(normal, alt).addScaledVector(pendiente, sub);
          listas.get(m)!.push(new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(base).multiply(new THREE.Matrix4().makeScale(...tamano)));
        };
        const recta = (m: THREE.Material, long: number, alt: number, hacia: number, tamano: [number, number, number]) => {
          const p = a.clone().addScaledVector(u, long).addScaledVector(fuera, hacia).setY(y + alt);
          const ejes = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(v(0, 1, 0), fuera), v(0, 1, 0), fuera);
          listas.get(m)!.push(new THREE.Matrix4().makeTranslation(p.x, p.y, p.z).multiply(ejes).multiply(new THREE.Matrix4().makeScale(...tamano)));
        };

        for (let k = 0; k < nLosas; k++) {
          const medio = (k + 0.5) * paso;
          const hundida = fila < 2 && rnd() < 0.24;
          const ancho = paso - 10;
          if (hundida) {
            // Vano abierto entre dos vigas: suelo llano, muro al fondo y un dintel en sombra
            recta(mat.losaOscura, medio, fila * ALTO_FILA + 1.5, 6 + fila * 116 + FONDO / 2, [ancho, 3, FONDO]);
            recta(mat.losa, medio, fila * ALTO_FILA + 15, 6 + fila * 116 + FONDO * 0.82, [ancho, 30, 8]);
            recta(mat.hueco, medio, fila * ALTO_FILA + 14, 6 + fila * 116 + FONDO * 0.82 - 4.2, [ancho * 0.8, 1.6, 1]);
          } else {
            const hondo = rnd() < 0.3 ? -5 : 0; // algunas losas quedan más bajas que sus vecinas
            inclinada(mat.losa, medio, hondo, FONDO / 2, [ancho, 5, FONDO]);
            // Troneras oscuras cerca del borde superior
            if (rnd() < 0.55) for (const d of [-0.2, 0.2]) inclinada(mat.hueco, medio + d * ancho, hondo + 2.6, FONDO * 0.86, [13, 0.6, 2.4]);
          }
          // Viga en cada junta, más alta junto a los vanos
          inclinada(mat.viga, k * paso, hundida ? 7 : 3.5, FONDO / 2 + 1, [6, hundida ? 20 : 10, FONDO + 8]);
          if (hundida) inclinada(mat.viga, (k + 1) * paso, 7, FONDO / 2 + 1, [6.2, 20, FONDO + 8.2]);
        }
        // Coronación y cuerpo bajo la fila
        inclinada(mat.viga, largo / 2, 3, FONDO + 3, [largo + 6, 9, 7]);
        recta(mat.losaOscura, largo / 2, (fila * ALTO_FILA) / 2 - 1, 5 + fila * 116 + FONDO / 2 + 6, [largo, fila * ALTO_FILA + 0.5, FONDO + 12]);
        recta(mat.viga, largo / 2, fila * ALTO_FILA + 1.5, 4 + fila * 116, [largo + 4, 5, 5]);
      }
    }
  }
  const volumenes = new THREE.Group();
  g.add(volumenes);
  const cajaUnidad = new THREE.BoxGeometry(1, 1, 1);
  for (const [m, lista] of listas) {
    const inst = new THREE.InstancedMesh(cajaUnidad, m, lista.length);
    lista.forEach((x, i) => inst.setMatrixAt(i, x));
    inst.frustumCulled = false;
    inst.receiveShadow = true;
    volumenes.add(inst);
  }

  // Puerta monumental al fondo del eje (propuesta)
  const fin = c[c.length - 1][0];
  for (const s of [-1, 1]) {
    volumenes.add(caja(Math.min(s * 26, s * 330), Math.max(s * 26, s * 330), y, y + 74, fin + 20, fin + 140, mat.viga));
    volumenes.add(caja(Math.min(s * 26, s * 120), Math.max(s * 26, s * 120), y, y + 112, fin + 60, fin + 160, mat.losa));
  }
  volumenes.add(caja(-26, 26, y + 60, y + 112, fin + 70, fin + 150, mat.losa));

  // Mesetas lejanas (propuesta)
  const lejos = new THREE.InstancedMesh(cajaUnidad, mat.losaOscura, 80);
  const mtx = new THREE.Matrix4();
  for (let i = 0; i < 80; i++) {
    const ang = (i / 80) * Math.PI * 2;
    const d = 4300 + rnd() * 900;
    const h = 120 + rnd() * 200;
    mtx.compose(
      v(Math.sin(ang) * d, y + h / 2, Math.cos(ang) * d),
      new THREE.Quaternion().setFromAxisAngle(v(0, 1, 0), ang),
      v(480 + rnd() * 460, h, 500),
    );
    lejos.setMatrixAt(i, mtx);
  }
  lejos.frustumCulled = false;
  g.add(lejos);
  suelo.receiveShadow = true;
  // Las sombras de estas piezas salen de sombraLejana, no del mapa cercano
  volumenes.traverse((o) => { o.castShadow = false; });
  return { grupo: g, volumenes };
}
