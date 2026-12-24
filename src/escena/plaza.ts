import * as THREE from 'three/webgpu';
import { M } from './medidas';
import { mat } from './materiales';
import { caja } from './plataforma';
import { azar } from './azar';

/** Explanada, gradas de losas inclinadas y horizonte. */
export function crearPlaza() {
  const g = new THREE.Group();
  g.name = 'plaza';
  const y = M.plaza.y;

  const suelo = new THREE.Mesh(new THREE.PlaneGeometry(14000, 14000), mat.suelo);
  suelo.rotation.x = -Math.PI / 2;
  suelo.position.y = y;
  g.add(suelo);

  // Cada tramo del contorno lleva filas de losas que suben hacia fuera.
  const cajaUnidad = new THREE.BoxGeometry(1, 1, 1);
  const claras: THREE.Matrix4[] = [];
  const oscuras: THREE.Matrix4[] = [];
  const c = M.plaza.contorno;
  const rnd = azar(7);
  for (const s of [-1, 1]) {
    for (let i = 1; i < c.length; i++) {
      const a = new THREE.Vector3(s * c[i - 1][1], y, c[i - 1][0]);
      const b = new THREE.Vector3(s * c[i][1], y, c[i][0]);
      const largo = a.distanceTo(b);
      const u = b.clone().sub(a).normalize();
      const fuera = new THREE.Vector3(u.z, 0, -u.x).multiplyScalar(s);
      const nLosas = Math.max(2, Math.round(largo / 130));
      const paso = largo / nLosas;
      for (let fila = 0; fila < 3; fila++) {
        const fondo = 100;
        const inclinacion = 0.26;
        const y0 = fila * 32;
        for (let k = 0; k < nLosas; k++) {
          const centro = a.clone()
            .addScaledVector(u, (k + 0.5) * paso)
            .addScaledVector(fuera, 6 + fila * 116 + fondo / 2);
          const base = new THREE.Matrix4().makeBasis(u, new THREE.Vector3(0, 1, 0), new THREE.Vector3().crossVectors(u, new THREE.Vector3(0, 1, 0)));
          const haciaFuera = Math.sign(new THREE.Vector3().crossVectors(u, new THREE.Vector3(0, 1, 0)).dot(fuera));
          const giro = new THREE.Matrix4().makeRotationX(-haciaFuera * inclinacion);
          const losa = new THREE.Matrix4()
            .makeTranslation(centro.x, y + y0 + (fondo / 2) * Math.tan(inclinacion) + 3, centro.z)
            .multiply(base).multiply(giro)
            .multiply(new THREE.Matrix4().makeScale(paso - 9 - rnd() * 5, 5, fondo));
          claras.push(losa);
          // Cuerpo oscuro bajo la losa: deja ver las juntas en sombra
          oscuras.push(new THREE.Matrix4()
            .makeTranslation(centro.x, y + y0 / 2 + 3, centro.z)
            .multiply(base)
            .multiply(new THREE.Matrix4().makeScale(paso, y0 + 6, fondo + 12)));
        }
      }
    }
  }
  for (const [lista, m] of [[claras, mat.losa], [oscuras, mat.losaOscura]] as const) {
    const inst = new THREE.InstancedMesh(cajaUnidad, m, lista.length);
    lista.forEach((x, i) => inst.setMatrixAt(i, x));
    inst.frustumCulled = false;
    g.add(inst);
  }

  // Puerta monumental al fondo del eje (propuesta)
  const fin = c[c.length - 1][0];
  for (const s of [-1, 1]) {
    g.add(caja(Math.min(s * 26, s * 330), Math.max(s * 26, s * 330), y, y + 74, fin + 20, fin + 140, mat.losa));
    g.add(caja(Math.min(s * 26, s * 120), Math.max(s * 26, s * 120), y, y + 112, fin + 60, fin + 160, mat.piedraMedia));
  }
  g.add(caja(-26, 26, y + 60, y + 112, fin + 70, fin + 150, mat.piedraMedia));

  // Mesetas lejanas (propuesta)
  const lejos = new THREE.InstancedMesh(cajaUnidad, mat.losa, 40);
  const mtx = new THREE.Matrix4();
  for (let i = 0; i < 40; i++) {
    const ang = -1.25 + (i / 39) * 2.5;
    const d = 4300 + rnd() * 900;
    const h = 120 + rnd() * 200;
    mtx.compose(
      new THREE.Vector3(Math.sin(ang) * d, y + h / 2, Math.cos(ang) * d),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang),
      new THREE.Vector3(480 + rnd() * 460, h, 500),
    );
    lejos.setMatrixAt(i, mtx);
  }
  lejos.frustumCulled = false;
  g.add(lejos);
  return g;
}
