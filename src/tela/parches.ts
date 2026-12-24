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
  /** También está sujeta la última fila. */
  dosExtremos: boolean;
  /** Posición inicial de cada partícula. */
  posicion(i: number, j: number): THREE.Vector3;
}

interface Patron {
  nombre: string;
  nu: number;
  nv: number;
  largo: number;
  ancho: number;
  peso?: number;
  /** Línea de costura, con t de 0 a 1 a lo ancho. */
  costura(t: number): THREE.Vector3;
  /** Hacia dónde sale la tela al empezar. */
  salida(t: number): THREE.Vector3;
  /** Segunda costura, si la tela queda sujeta por los dos extremos. */
  final?(t: number): THREE.Vector3;
}

/**
 * Coloca un paño a partir de su costura. Donde hay más tela que sitio, el
 * sobrante se pliega en zigzag, así cada hilo empieza con su largo real.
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
    nombre: p.nombre, nu: p.nu, nv: p.nv, largo: p.largo, ancho: p.ancho, peso: p.peso ?? 1, dosExtremos: !!p.final,
    posicion(i, j) {
      const s = i / (p.nu - 1);
      const t = j / (p.nv - 1);
      const dt = 1 / (p.nv - 1);
      const q = lisa(s, t);
      const lado = lisa(s, Math.min(1, t + dt)).sub(lisa(s, Math.max(0, t - dt)));
      const separacion = lado.length() / (t > 0 && t < 1 ? 2 : 1);
      const largo = lisa(Math.min(1, s + 0.01), t).sub(lisa(Math.max(0, s - 0.01), t));
      const normal = lado.cross(largo).normalize();
      const pliegue = 0.5 * Math.sqrt(Math.max(0, hilo ** 2 - separacion ** 2));
      return q.addScaledVector(normal, j % 2 ? pliegue : -pliegue);
    },
  };
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const entre = (a: THREE.Vector3, b: THREE.Vector3) => (t: number) => a.clone().lerp(b, t);

/** Costura por encima del brazo, entre el hombro (0) y la muñeca (1). */
function brazo(lado: 1 | -1, desde: number, hasta: number) {
  const curva = lado > 0
    ? [v(0.17, 1.455, 0), v(0.46, 1.435, 0.05), v(0.7, 1.455, 0.13)]
    : [v(-0.17, 1.455, 0), v(-0.46, 1.455, 0.03), v(-0.69, 1.515, 0.09)];
  const linea = new THREE.CatmullRomCurve3(curva);
  return (t: number) => linea.getPoint(desde + (hasta - desde) * t);
}

/** Abre la salida en abanico alrededor de una dirección. */
const abanico = (centro: THREE.Vector3, apertura: THREE.Vector3) => (t: number) => centro.clone().addScaledVector(apertura, t - 0.5);

/** La tira suelta de la fase 2, sobre el antebrazo izquierdo. */
export const unaTira = (): Parche[] => [
  pano({ nombre: 'tira', nu: 96, nv: 24, largo: 1.7, ancho: 0.55, costura: brazo(1, 0.72, 0.97), salida: abanico(v(0.35, 1, -0.05), v(0.25, 0, 0)) }),
];

/** Todas las telas de la escena, unas 37.000 partículas. */
export function vestuario(): Parche[] {
  const lista: Patron[] = [];
  for (const s of [1, -1] as const) {
    const l = s > 0 ? 'izquierda' : 'derecha';
    // Haces que suben desde el antebrazo
    lista.push(
      { nombre: `haz-largo-${l}`, nu: 96, nv: 20, largo: 1.85, ancho: 0.46, costura: brazo(s, 0.8, 0.98), salida: abanico(v(s * 0.3, 1, -0.05), v(s * 0.2, 0, 0)) },
      { nombre: `haz-corto-${l}`, nu: 96, nv: 20, largo: 1.45, ancho: 0.5, costura: brazo(s, 0.62, 0.8), salida: abanico(v(s * 0.75, 1, -0.2), v(s * 0.2, 0, 0)) },
      // Lo que cae a los lados pesa más: si no, la corriente ascendente lo levanta todo
      // Banda que cuelga por detrás de la muñeca
      { nombre: `banda-${l}`, nu: 80, nv: 20, largo: 1.3, ancho: 0.34, peso: 12, costura: (t) => brazo(s, 0.7, 0.92)(t).add(v(0, -0.02, -0.045)), salida: abanico(v(s * 0.35, -1, -0.35), v(s * 0.15, 0, 0)) },
      // Paño ancho, del hombro al codo
      { nombre: `manto-${l}`, nu: 72, nv: 44, largo: 1.25, ancho: 0.95, peso: s > 0 ? 7 : 4.5, costura: (t) => brazo(s, 0.08, 0.58)(t).add(v(0, -0.01, -0.05)), salida: abanico(v(s * 0.9, -0.15, -0.6), v(s * 0.1, -0.5, 0)) },
      // Capa abierta, de la espalda al suelo
      { nombre: `capa-${l}`, nu: 72, nv: 36, largo: 1.4, ancho: 0.8, peso: 8, costura: entre(v(s * 0.1, 1.4, -0.105), v(s * 0.19, 1.42, -0.055)), salida: abanico(v(s * 0.4, -1, -0.55), v(s * 0.5, 0, 0.1)) },
    );
  }

  // Velo: una parte cae hacia atrás y otra pasa sobre la cara hasta el pecho
  const coronilla = (z: number) => (t: number) => {
    const a = (t - 0.5) * 2.5;
    return v(0.132 * Math.sin(a), 1.64 + 0.132 * Math.cos(a), z);
  };
  lista.push(
    { nombre: 'velo-espalda', nu: 72, nv: 44, largo: 1.35, ancho: 0.95, costura: coronilla(-0.012), salida: abanico(v(0, 0.1, -1), v(0.5, 0, 0)) },
    { nombre: 'velo-cara', nu: 40, nv: 36, largo: 0.6, ancho: 0.6, costura: coronilla(0.012), salida: () => v(0, 0.25, 1), final: entre(v(-0.16, 1.41, 0.095), v(0.16, 1.41, 0.095)) },
  );

  // Sobrefalda: cuatro paños alrededor de la cintura
  for (let k = 0; k < 4; k++) {
    const angulo = (t: number) => ((k + t) / 4) * Math.PI * 2 + Math.PI / 4;
    lista.push({
      nombre: `falda-${k}`, nu: 60, nv: 34, largo: 1.12, ancho: 0.85, peso: 5,
      costura: (t) => v(0.15 * Math.sin(angulo(t)), 1.05, 0.108 * Math.cos(angulo(t))),
      salida: (t) => v(0.42 * Math.sin(angulo(t)), -1, 0.38 * Math.cos(angulo(t))),
    });
  }
  return lista.map(pano);
}
