export type Vec3 = [number, number, number];

export interface Encuadre {
  id: string;
  nombre: string;
  posicion: Vec3;
  objetivo: Vec3;
  /** Distancia focal equivalente en sensor de 36 mm de ancho. */
  focal: number;
  /** Inclinación lateral de la cámara, en grados. */
  giro: number;
  formato: string;
  referencia?: 'frontal' | 'trasera';
  fijo?: boolean;
}

export const FORMATOS: Record<string, number> = {
  '16:9': 16 / 9,
  '2,39:1': 2.39,
  '1:1': 1,
  '9:16': 9 / 16,
};

const fijo = (id: string, nombre: string, posicion: Vec3, objetivo: Vec3, focal: number, giro = 0, extra: Partial<Encuadre> = {}): Encuadre =>
  ({ id, nombre, posicion, objetivo, focal, giro, formato: '16:9', fijo: true, ...extra });

export const ENCUADRES_FIJOS: Encuadre[] = [
  // Resueltos por ajuste de cámara sobre las imágenes de referencia
  fijo('frontal', 'Frontal', [7.14, -3.39, 35.81], [-0.19, 1.427, 0.376], 174, -0.75, { referencia: 'frontal' }),
  fijo('trasera', 'Trasera', [-0.297, 2.275, -7.747], [0.056, 1.07, 0.12], 67.9, 0, { referencia: 'trasera' }),
  // Propuestas para lo que no aparece en las referencias
  fijo('lateral-izq', 'Lateral izquierdo', [15, 2.6, 5.5], [0, 1.3, 0.2], 70),
  fijo('lateral-der', 'Lateral derecho', [-9, 1.2, 9], [0, 1.4, 0], 50),
  fijo('general', 'General de la plaza', [330, 110, 700], [-10, -40, 90], 30),
  fijo('peregrino', 'Desde la multitud', [24, -88, 175], [0, -12, 0], 30),
  fijo('eje', 'Eje de la plaza', [0, 20, 900], [0, -28, 0], 60),
  fijo('sobre-hombro', 'Sobre el hombro', [0.95, 1.95, -1.9], [-1.2, -0.4, 14], 32),
  fijo('tela', 'Prueba de tela', [2.4, 0.9, 4.4], [0.75, 1.75, 0], 48),
];

const CLAVE = 'dune3.encuadres';

export function leerGuardados(): Encuadre[] {
  try {
    return validar(JSON.parse(localStorage.getItem(CLAVE) ?? '[]'));
  } catch {
    return [];
  }
}

/** Devuelve false si el navegador no deja guardar (modo privado, cuota...). */
export function escribirGuardados(lista: Encuadre[]): boolean {
  try {
    localStorage.setItem(CLAVE, JSON.stringify(lista));
    return true;
  } catch {
    return false;
  }
}

const esVec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);

/** Filtra lo que no sea un encuadre válido, p. ej. al importar un JSON. */
export function validar(datos: unknown): Encuadre[] {
  if (!Array.isArray(datos)) return [];
  return datos.flatMap((d) => {
    if (!d || !esVec(d.posicion) || !esVec(d.objetivo) || !Number.isFinite(d.focal)) return [];
    return [{
      id: crypto.randomUUID(),
      nombre: String(d.nombre ?? 'Encuadre').slice(0, 60),
      posicion: d.posicion,
      objetivo: d.objetivo,
      focal: Math.min(300, Math.max(14, d.focal)),
      giro: Number.isFinite(d.giro) ? d.giro : 0,
      formato: d.formato in FORMATOS ? d.formato : '16:9',
    }];
  });
}
