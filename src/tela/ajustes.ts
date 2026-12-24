import { TELA_INICIAL, type AjustesTela } from './simulador';
import { FOCO_INICIAL, MAX_FOCOS, RATON_INICIAL, VIENTO_INICIAL, type AjustesRaton, type AjustesViento, type Foco } from './viento';

/** Todo lo que define cómo vuelan las telas. Es lo que se guarda y se exporta. */
export interface Ajuste {
  nombre: string;
  viento: AjustesViento;
  focos: Foco[];
  raton: AjustesRaton;
  tela: AjustesTela;
}

type Rangos<T> = { [K in keyof T]: [min: number, max: number] };

export const RANGOS: { viento: Rangos<AjustesViento>; foco: Rangos<Foco>; raton: Rangos<AjustesRaton>; tela: Rangos<AjustesTela> } = {
  viento: { direccion: [-180, 180], inclinacion: [-90, 90], fuerza: [0, 14], ascendente: [0, 10], apertura: [0, 2], turbulencia: [0, 1.2], rafagas: [0, 1] },
  foco: {
    x: [-4, 4], y: [-1, 5], z: [-4, 4], direccion: [-180, 180], inclinacion: [-90, 90],
    fuerza: [0, 14], radio: [0.2, 4], caida: [1, 8], rafagas: [0, 1],
  },
  raton: { influencia: [0, 1], fuerza: [0, 14] },
  tela: { peso: [15, 200], rigidez: [0, 1], velocidad: [0.1, 1] },
};

const ajuste = (nombre: string, viento: Partial<AjustesViento>, focos: Partial<Foco>[] = []): Ajuste => ({
  nombre,
  viento: { ...VIENTO_INICIAL, ...viento },
  focos: focos.map((f) => ({ ...FOCO_INICIAL, ...f })),
  raton: { ...RATON_INICIAL },
  tela: { ...TELA_INICIAL },
});

export const AJUSTES_FIJOS: Ajuste[] = [
  ajuste('Como en el vídeo', {}),
  ajuste('Calma', { fuerza: 0.5, ascendente: 1.3, turbulencia: 0.5 }),
  ajuste('Viento lateral', { direccion: 90, inclinacion: 8, fuerza: 5.5, ascendente: 2, turbulencia: 0.4 }),
  ajuste('Vendaval', { direccion: 125, inclinacion: 15, fuerza: 9.5, ascendente: 4, turbulencia: 0.6, rafagas: 0.8 }),
  ajuste('Dos chorros', { fuerza: 0.3, ascendente: 1.5, turbulencia: 0.8 }, [
    { x: 0.8, y: 0.7, z: 0, direccion: 90, inclinacion: 65, fuerza: 8, radio: 1.3 },
    { x: -0.8, y: 0.7, z: 0, direccion: -90, inclinacion: 65, fuerza: 8, radio: 1.3 },
  ]),
];

/** Copia los números de `de` que existan, dentro de su rango; el resto queda como en `base`. */
function completar<T extends object>(base: T, de: unknown, rangos: Rangos<T>): T {
  const r = { ...base };
  for (const k of Object.keys(rangos) as (keyof T)[]) {
    const x = (de as T | undefined)?.[k];
    if (typeof x === 'number' && Number.isFinite(x)) r[k] = Math.min(rangos[k][1], Math.max(rangos[k][0], x)) as T[keyof T];
  }
  return r;
}

/** Lee un ajuste de datos externos. Devuelve null si no se parece a uno. */
export function leerAjuste(d: unknown): Ajuste | null {
  const o = d as Partial<Ajuste> | null;
  if (!o || typeof o !== 'object' || !o.viento || typeof o.viento !== 'object') return null;
  return {
    nombre: String(o.nombre ?? 'Ajuste').slice(0, 60),
    viento: completar(VIENTO_INICIAL, o.viento, RANGOS.viento),
    focos: (Array.isArray(o.focos) ? o.focos : []).slice(0, MAX_FOCOS).map((f) => completar(FOCO_INICIAL, f, RANGOS.foco)),
    raton: completar(RATON_INICIAL, o.raton, RANGOS.raton),
    tela: completar(TELA_INICIAL, o.tela, RANGOS.tela),
  };
}

const CLAVE_ACTUAL = 'dune3.tela.2';
const CLAVE_PROPIOS = 'dune3.vientos';

function leer(clave: string): unknown {
  try { return JSON.parse(localStorage.getItem(clave) ?? 'null'); } catch { return null; }
}

/** Devuelve false si el navegador no deja guardar. */
function escribir(clave: string, datos: unknown): boolean {
  try { localStorage.setItem(clave, JSON.stringify(datos)); return true; } catch { return false; }
}

export const leerActual = () => leerAjuste(leer(CLAVE_ACTUAL)) ?? AJUSTES_FIJOS[0];
export const escribirActual = (a: Ajuste) => escribir(CLAVE_ACTUAL, a);

export function leerLista(d: unknown): Ajuste[] {
  return (Array.isArray(d) ? d : [d]).flatMap((x) => leerAjuste(x) ?? []);
}
export const leerPropios = () => leerLista(leer(CLAVE_PROPIOS));
export const escribirPropios = (l: Ajuste[]) => escribir(CLAVE_PROPIOS, l);
