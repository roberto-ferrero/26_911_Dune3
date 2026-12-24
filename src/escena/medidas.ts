/**
 * Medidas de la maqueta, en metros.
 *
 * Origen: los pies de la mujer. Ella mira hacia +Z (la plaza); la concavidad
 * queda detrás, en -Z. Plataforma y cámaras salen de ajustar a la vez las
 * esquinas de los bloques en la imagen frontal y en la trasera, tomando 1,72 m
 * como altura de la mujer. Lo marcado como "propuesta" no sale en las referencias.
 */
export const M = {
  mujer: { altura: 1.72 },

  plataforma: {
    bloqueInterior: 0.653, // x donde empieza cada bloque lateral
    bloqueExterior: 1.264,
    bloqueFrente: 1.284,
    bloqueFondo: 0.511,
    bloqueAlto: 0.323,
    centroFrente: 0.965,
    centroFondo: 0.395,
    centroAlto: 0.311,
    peldanoMitad: 0.604,
    peldanoFondo: -0.382,
    suelo: -0.45,
    base: -7,
  },

  concavidad: { radio: 8.5, profundidad: 12, centroY: 8.05, bordeZ: 0.35 },

  plaza: {
    y: -90, // la separación entre personas en la imagen trasera pide unos 90 m de caída
    inicioZ: 70,
    pasilloX: 63, // pasillos longitudinales
    pasilloAncho: 9,
    pasillosZ: [740, 1390], // pasillos transversales
    // Semiancho de la explanada a cada distancia
    contorno: [
      [70, 245],
      [870, 230],
      [1280, 100],
      [2450, 100],
    ] as [number, number][],
  },

  // Propuesta: solo se intuye que la estructura es enorme.
  palacio: { mitad: 120, alto: 52 },
} as const;

/** Semiancho de la plaza a una distancia z. */
export function semianchoPlaza(z: number): number {
  const c = M.plaza.contorno;
  for (let i = 1; i < c.length; i++) {
    const [z0, x0] = c[i - 1];
    const [z1, x1] = c[i];
    if (z <= z1) return x0 + ((x1 - x0) * Math.max(0, z - z0)) / (z1 - z0);
  }
  return c[c.length - 1][1];
}
