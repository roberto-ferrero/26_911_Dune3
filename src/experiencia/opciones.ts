/** Lo que se puede ajustar de la representación. Se guarda en el navegador. */
export interface OpcionesFuncion {
  /** Parte del viento que decide la música, de 0 a 1. */
  influencia: number;
  volumen: number;
  /** Segundos que tarda en alzar los brazos. */
  gesto: number;
  /** Segundos que tarda la cámara en dar la vuelta. */
  vuelta: number;
}

export const RANGOS_FUNCION: { [K in keyof OpcionesFuncion]: [number, number] } = { influencia: [0, 1], volumen: [0, 1], gesto: [4, 40], vuelta: [60, 360] };
const INICIAL: OpcionesFuncion = { influencia: 0.65, volumen: 0.85, gesto: 14, vuelta: 150 };
const CLAVE = 'dune3.funcion';

export function leerOpciones(): OpcionesFuncion {
  const r = { ...INICIAL };
  try {
    const d = JSON.parse(localStorage.getItem(CLAVE) ?? '{}');
    for (const k of Object.keys(r) as (keyof OpcionesFuncion)[]) if (Number.isFinite(d[k])) r[k] = Math.min(RANGOS_FUNCION[k][1], Math.max(RANGOS_FUNCION[k][0], d[k]));
  } catch { /* se quedan los valores iniciales */ }
  return r;
}

export function guardarOpciones(o: OpcionesFuncion) {
  try { localStorage.setItem(CLAVE, JSON.stringify(o)); } catch { /* sin almacenamiento no se recuerdan */ }
}
