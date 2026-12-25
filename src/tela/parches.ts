import * as THREE from 'three/webgpu';

/** Paño en reposo: una rejilla nu × nv con la primera fila sujeta. */
export interface Parche {
  nombre: string;
  nu: number; // a lo largo
  nv: number; // a lo ancho
  largo: number;
  ancho: number;
  /** Peso respecto al del panel de control. */
  peso: number;
  /** Banda del espectro de la música que la empuja, de 0 (graves) a 7 (agudos). Admite decimales. */
  banda: number;
  /** Resistencia a doblarse respecto a la del panel. */
  rigidez: number;
  tejido: 'gasa' | 'raso';
  /** El último hilo se une al primero, como en una falda. */
  cerrado: boolean;
  /** También está sujeta la última fila. */
  dosExtremos: boolean;
  /** Posición inicial de cada partícula. */
  posicion(i: number, j: number): THREE.Vector3;
  /** Distancia entre dos partículas con la tela extendida. `dj` ya tiene en cuenta el cierre. */
  distancia(i: number, i2: number, dj: number): number;
}

interface Patron {
  nombre: string;
  nu: number;
  nv: number;
  largo: number;
  ancho: number;
  peso?: number;
  banda: number;
  /** Línea de costura, con t de 0 a 1 a lo ancho. */
  costura(t: number): THREE.Vector3;
  /** Hacia dónde sale la tela al empezar. */
  salida(t: number): THREE.Vector3;
  /** Segunda costura, si la tela queda sujeta por los dos extremos. */
  final?(t: number): THREE.Vector3;
}

/**
 * Coloca un paño a partir de su costura. Donde hay más tela que sitio, el
 * sobrante se pliega en ondas de cuatro hilos, así cada uno empieza con su largo real.
 */
function pano(p: Patron): Parche {
  const lisa = (s: number, t: number) => {
    const a = p.costura(t);
    const dir = p.salida(t).normalize();
    if (!p.final) return a.addScaledVector(dir, s * p.largo * 0.98);
    const b = p.final(t);
    const holgura = Math.sqrt(Math.max(0, p.largo ** 2 - a.distanceTo(b) ** 2)) * 0.6;
    return a.lerp(b, s).addScaledVector(dir, Math.sin(Math.PI * s) * holgura);
  };
  const hilo = p.ancho / (p.nv - 1);
  return {
    nombre: p.nombre, nu: p.nu, nv: p.nv, largo: p.largo, ancho: p.ancho, peso: p.peso ?? 1, banda: p.banda, rigidez: 1, tejido: 'gasa', cerrado: false, dosExtremos: !!p.final,
    distancia: (i, i2, dj) => Math.hypot(((i2 - i) * p.largo) / (p.nu - 1), dj * hilo),
    posicion(i, j) {
      const s = i / (p.nu - 1);
      const t = j / (p.nv - 1);
      const dt = 1 / (p.nv - 1);
      const q = lisa(s, t);
      const lado = lisa(s, Math.min(1, t + dt)).sub(lisa(s, Math.max(0, t - dt)));
      const separacion = lado.length() / (t > 0 && t < 1 ? 2 : 1);
      const largo = lisa(Math.min(1, s + 0.01), t).sub(lisa(Math.max(0, s - 0.01), t));
      const normal = lado.cross(largo).normalize();
      const pliegue = Math.sqrt(Math.max(0, hilo ** 2 - separacion ** 2));
      // En la costura el fruncido va prensado
      return q.addScaledVector(normal, [0, 1, 0, -1][j % 4] * pliegue * (i === 0 || (p.final && i === p.nu - 1) ? 0.15 : 1));
    },
  };
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const entre = (a: THREE.Vector3, b: THREE.Vector3) => (t: number) => a.clone().lerp(b, t);

/** Costura por encima de la manga, entre el hombro (0) y la muñeca (1). */
function brazo(lado: 1 | -1, desde: number, hasta: number) {
  const curva = lado > 0
    ? [v(0.16, 1.428, -0.025), v(0.28, 1.412, -0.01), v(0.41, 1.406, 0.015), v(0.52, 1.404, 0.045), v(0.62, 1.415, 0.075)]
    : [v(-0.16, 1.428, -0.025), v(-0.28, 1.42, -0.02), v(-0.41, 1.424, -0.003), v(-0.52, 1.442, 0.02), v(-0.62, 1.48, 0.045)];
  const linea = new THREE.CatmullRomCurve3(curva);
  return (t: number) => linea.getPoint(desde + (hasta - desde) * t);
}

/** Abre la salida en abanico alrededor de una dirección. */
const abanico = (centro: THREE.Vector3, apertura: THREE.Vector3) => (t: number) => centro.clone().addScaledVector(apertura, t - 0.5);

/** Contorno de la cintura, por fuera del corpiño. El ángulo 0 mira a la plaza. */
const cintura = (angulo: number, holgura = 0) => v((0.141 + holgura) * Math.sin(angulo), 1.064, 0.033 + (0.097 + holgura) * Math.cos(angulo));

/** Punto del escote justo por fuera del cuerpo con el que choca la tela. */
const pecho = (x: number, y: number) => {
  const k = (y - 1.36) / 0.04;
  const [rx, rz, cz] = [0.17 - 0.018 * k, 0.102 - 0.024 * k, -0.02 - 0.015 * k];
  return v(x, y, cz + (rz + 0.011) * Math.sqrt(1 - (x / (rx + 0.011)) ** 2));
};

/**
 * Falda de raso cortada al bies: un sector de corona circular, liso en la cadera
 * y con vuelo en el bajo. Es algo más larga que la pierna para posarse en el suelo.
 */
function falda(nu: number, nv: number): Parche {
  const largo = 1.17, vuelo = 4;
  const contorno = Array.from({ length: 400 }, (_, k) => cintura((k / 400) * 2 * Math.PI)
    .distanceTo(cintura(((k + 1) / 400) * 2 * Math.PI))).reduce((a, b) => a + b);
  const sector = (vuelo - contorno) / largo;
  const r0 = contorno / sector;
  return {
    nombre: 'falda', nu, nv, largo, ancho: contorno, peso: 16, banda: 0.5, rigidez: 2.5, tejido: 'raso', cerrado: true, dosExtremos: false,
    posicion(i, j) {
      const s = i / (nu - 1), a = (j / nv) * 2 * Math.PI;
      const q = cintura(a);
      const abre = 0.48 * s * largo * 0.86;
      return q.add(v(Math.sin(a) * abre, -s * largo * 0.86, Math.cos(a) * abre * 0.9));
    },
    distancia(i, i2, dj) {
      const r1 = r0 + (i * largo) / (nu - 1), r2 = r0 + (i2 * largo) / (nu - 1);
      return Math.sqrt(Math.max(0, r1 * r1 + r2 * r2 - 2 * r1 * r2 * Math.cos((dj * sector) / nv)));
    },
  };
}

/** La tira suelta de la fase 2, sobre el antebrazo izquierdo. */
export const unaTira = (): Parche[] => [
  pano({ nombre: 'tira', banda: 4, nu: 96, nv: 24, largo: 1.7, ancho: 0.55, costura: brazo(1, 0.72, 0.97), salida: abanico(v(0.35, 1, -0.05), v(0.25, 0, 0)) }),
];

/** Todas las telas de la escena, unas 53.000 partículas. `hilos` reduce la trama en equipos modestos. */
export function vestuario(hilos = 1): Parche[] {
  const lista: Patron[] = [];
  for (const s of [1, -1] as const) {
    const l = s > 0 ? 'izquierda' : 'derecha';
    // Haces que suben desde el antebrazo
    lista.push(
      { nombre: `haz-largo-${l}`, banda: s > 0 ? 6 : 5, nu: 96, nv: 26, largo: 1.9, ancho: 0.62, costura: brazo(s, 0.86, 0.98), salida: abanico(v(s * 0.3, 1, -0.05), v(s * 0.2, 0, 0)) },
      { nombre: `haz-corto-${l}`, banda: s > 0 ? 4 : 5.5, nu: 96, nv: 26, largo: 1.5, ancho: 0.64, costura: brazo(s, 0.66, 0.77), salida: abanico(v(s * 0.75, 1, -0.2), v(s * 0.2, 0, 0)) },
      // Lo que cae a los lados pesa más: si no, la corriente ascendente lo levanta todo
      // Banda que cuelga por detrás de la muñeca
      { nombre: `banda-${l}`, banda: s > 0 ? 3 : 2, nu: 80, nv: 20, largo: 1.3, ancho: 0.4, peso: 8, costura: (t) => brazo(s, 0.7, 0.92)(t).add(v(0, -0.03, -0.045)), salida: abanico(v(s * 0.35, -1, -0.35), v(s * 0.15, 0, 0)) },
      // Paño ancho, del hombro al codo
      { nombre: `manto-${l}`, banda: s > 0 ? 1.5 : 2.5, nu: 72, nv: 44, largo: 1.25, ancho: 0.95, peso: s > 0 ? 7 : 4.5, costura: (t) => brazo(s, 0.06, 0.42)(t).add(v(0, -0.01, -0.05)), salida: abanico(v(s * 0.9, -0.15, -0.6), v(s * 0.1, -0.5, 0)) },
      // Capa abierta, de la espalda al suelo
      { nombre: `capa-${l}`, banda: s > 0 ? 0.5 : 1, nu: 72, nv: 36, largo: 1.4, ancho: 0.8, peso: 8, costura: entre(v(s * 0.115, 1.33, -0.112), v(s * 0.16, 1.405, -0.075)), salida: abanico(v(s * 0.4, -1, -0.55), v(s * 0.5, 0, 0.1)) },
    );
  }

  // Velo: una parte cae hacia atrás y otra pasa sobre la cara hasta el pecho
  const coronilla = (z: number, arco: number) => (t: number) => {
    const a = (t - 0.5) * arco;
    return v(0.118 * Math.sin(a), 1.602 + 0.12 * Math.cos(a), z);
  };
  lista.push(
    { nombre: 'velo-espalda', banda: 3.5, nu: 72, nv: 44, largo: 1.35, ancho: 0.95, costura: coronilla(-0.068, 2.5), salida: abanico(v(0, 0.1, -1), v(0.5, 0, 0)) },
    { nombre: 'velo-cara', banda: 7, nu: 40, nv: 36, peso: 6, largo: 0.45, ancho: 0.38, costura: coronilla(-0.045, 3.6), salida: () => v(0, 0.25, 1), final: (t) => pecho((t - 0.5) * 0.24, 1.37) },
  );

  // Gasa fruncida que cubre el corpiño, del escote a la cintura
  lista.push({
    nombre: 'pechera', banda: 4, nu: 32, nv: 48, largo: 0.36, ancho: 0.62, peso: 4,
    costura: (t) => pecho((t - 0.5) * 0.28, 1.388), salida: () => v(0, 0, 1),
    final: (t) => cintura((t - 0.5) * 2.4, 0.006),
  });

  // Dos paños transparentes a los lados de la falda
  for (const s of [1, -1]) {
    const angulo = (t: number) => s * (0.35 + t * 1.75);
    lista.push({
      nombre: `sobrefalda-${s > 0 ? 'izquierda' : 'derecha'}`, banda: s > 0 ? 1 : 2, nu: 60, nv: 34, largo: 1.12, ancho: 1, peso: 14,
      costura: (t) => cintura(angulo(t), 0.012),
      salida: (t) => v(0.55 * Math.sin(angulo(t)), -1, 0.5 * Math.cos(angulo(t))),
    });
  }
  const menos = (n: number) => Math.max(8, Math.round((n * hilos) / 2) * 2);
  return [falda(menos(84), menos(216)), ...lista.map((p) => pano({ ...p, nu: menos(p.nu), nv: menos(p.nv) }))];
}
