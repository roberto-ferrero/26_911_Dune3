import { BANDAS } from '../tela/viento';

/** Límites de las bandas en Hz: de los bajos a los armónicos de las sopranos. */
const LIMITES = [80, 160, 280, 460, 750, 1200, 1900, 3000, 5000];
const FRECUENCIA = 12000;
const VENTANA = 1024;
/** Instantes por segundo. */
const RITMO = 30;

/** El espectro de toda la pieza, calculado de una vez: así se sabe dónde empieza, dónde acaba y dónde están sus cumbres. */
export interface Espectro {
  duracion: number;
  /** Momento en que se oye la primera nota y en que se apaga la última, en segundos. */
  inicio: number;
  fin: number;
  /** Fuerza de una banda, de 0 a 1, en un instante. */
  leer(banda: number, t: number): number;
  /** Media de todas las bandas. */
  nivel(t: number): number;
  dibujar(c: HTMLCanvasElement): void;
}

/** Transformada rápida de Fourier en el sitio, base 2. */
function fourier(re: Float32Array, im: Float32Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let l = 2; l <= n; l <<= 1) {
    const a = (-2 * Math.PI) / l, m = l >> 1;
    for (let k = 0; k < m; k++) {
      const c = Math.cos(a * k), s = Math.sin(a * k);
      for (let i = k; i < n; i += l) {
        const x = re[i + m] * c - im[i + m] * s, y = re[i + m] * s + im[i + m] * c;
        re[i + m] = re[i] - x; im[i + m] = im[i] - y;
        re[i] += x; im[i] += y;
      }
    }
  }
}

const descansar = () => new Promise((r) => setTimeout(r));

/** Analiza un archivo de audio. Lo lee a 12 kHz, que basta para el viento y ocupa poco. */
export async function analizar(datos: ArrayBuffer): Promise<Espectro> {
  const audio = await new OfflineAudioContext(1, 1, FRECUENCIA).decodeAudioData(datos);
  const canales = Array.from({ length: audio.numberOfChannels }, (_, k) => audio.getChannelData(k));
  const salto = FRECUENCIA / RITMO;
  const n = Math.max(1, Math.ceil(audio.length / salto));
  const db = new Float32Array(n * BANDAS), total = new Float32Array(n);
  const re = new Float32Array(VENTANA), im = new Float32Array(VENTANA);
  const campana = Float32Array.from(re, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / VENTANA));
  const cubo = LIMITES.map((f) => Math.round((f / FRECUENCIA) * VENTANA));
  for (let t = 0; t < n; t++) {
    const desde = Math.round(t * salto) - VENTANA / 2;
    for (let i = 0; i < VENTANA; i++) {
      let x = 0;
      for (const c of canales) x += c[desde + i] ?? 0;
      re[i] = (x / canales.length) * campana[i];
    }
    im.fill(0);
    fourier(re, im);
    let suma = 0;
    for (let b = 0; b < BANDAS; b++) {
      let e = 0;
      for (let k = cubo[b]; k < cubo[b + 1]; k++) e += re[k] * re[k] + im[k] * im[k];
      suma += e;
      db[t * BANDAS + b] = 10 * Math.log10(e + 1e-9);
    }
    total[t] = 10 * Math.log10(suma + 1e-9);
    if (t % 1500 === 1499) await descansar(); // no congela la página
  }

  // Dónde empieza y acaba: lo que queda a menos de 38 dB de la cumbre
  const cumbre = total.reduce((a, b) => Math.max(a, b), -90);
  const suena = (x: number) => x > cumbre - 38;
  const inicio = Math.max(0, total.findIndex(suena)) / RITMO;
  const fin = (n - [...total].reverse().findIndex(suena)) / RITMO;

  const valor = new Float32Array(n * BANDAS);
  const bajada = Math.exp(-1 / (RITMO * 0.45)), subida = Math.exp(-1 / (RITMO * 0.07));
  for (let b = 0; b < BANDAS; b++) {
    const serie = Float32Array.from({ length: n }, (_, t) => db[t * BANDAS + b]);
    const orden = serie.filter((_, t) => suena(total[t])).sort();
    const suelo = orden[Math.floor(orden.length * 0.08)] ?? -60, techo = Math.max(suelo + 6, orden[Math.floor(orden.length * 0.97)] ?? 0);
    // Media de los ocho segundos vecinos: destaca cada entrada sobre lo que la rodea
    const acumulado = new Float64Array(n + 1);
    for (let t = 0; t < n; t++) acumulado[t + 1] = acumulado[t] + Math.max(serie[t], suelo - 12);
    const w = RITMO * 4;
    let v = 0;
    for (let t = 0; t < n; t++) {
      const a = Math.max(0, t - w), z = Math.min(n, t + w);
      const media = (acumulado[z] - acumulado[a]) / (z - a);
      const absoluto = Math.min(1, Math.max(0, (serie[t] - suelo) / (techo - suelo)));
      const relativo = Math.min(1, Math.max(0, 0.5 + (serie[t] - media) / 14));
      const x = suena(total[t]) ? 0.55 * absoluto + 0.45 * relativo : absoluto * 0.2;
      v = x > v ? x + (v - x) * subida : x + (v - x) * bajada;
      valor[t * BANDAS + b] = v;
    }
  }
  const leer = (banda: number, t: number) => {
    const x = t * RITMO, k = Math.floor(x);
    if (k < 0 || k + 1 >= n) return 0;
    const f = x - k;
    return valor[k * BANDAS + banda] * (1 - f) + valor[(k + 1) * BANDAS + banda] * f;
  };
  return {
    duracion: audio.duration, inicio, fin, leer,
    nivel(t) {
      let s = 0;
      for (let b = 0; b < BANDAS; b++) s += leer(b, t);
      return s / BANDAS;
    },
    dibujar(c) {
      const g = c.getContext('2d')!;
      const { width: w, height: h } = c;
      const img = g.createImageData(w, h);
      for (let x = 0; x < w; x++) {
        for (let y = 0; y < h; y++) {
          const b = (1 - (y + 0.5) / h) * BANDAS - 0.5, b0 = Math.min(BANDAS - 1, Math.max(0, Math.floor(b))), b1 = Math.min(BANDAS - 1, b0 + 1);
          const t = (x / w) * audio.duration, f = Math.min(1, Math.max(0, b - b0));
          const v = (leer(b0, t) * (1 - f) + leer(b1, t) * f) ** 1.6;
          img.data.set([40 + 215 * Math.min(1, v * 1.3), 30 + 190 * v, 24 + 130 * v * v, 255], (y * w + x) * 4);
        }
      }
      g.putImageData(img, 0, 0);
    },
  };
}
