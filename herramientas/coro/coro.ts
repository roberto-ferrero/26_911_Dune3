import { azar } from '../../src/escena/azar';

/**
 * Coro sintético que suena mientras no se elige una grabación. No es la obra de
 * Tallis: es una pieza propia con su mismo plan, voces que entran una a una hasta llenar la sala.
 */
const FRECUENCIA = 32000;
const DURACION = 158;

// Acordes en modo dórico sobre Sol, en semitonos desde Sol; cada uno dura un compás
const ACORDES = [
  [0, 3, 7], [0, 3, 7], [5, 9, 0], [0, 3, 7], [10, 2, 5], [5, 9, 0], [3, 7, 10], [10, 2, 5],
  [0, 3, 7], [7, 10, 2], [5, 9, 0], [10, 2, 5], [3, 7, 10], [5, 9, 0], [7, 11, 2], [0, 3, 7],
];
const COMPAS = 4.6;

/** Formantes de una «o» abierta: centro, anchura y peso. */
const VOCAL = [[480, 110, 1], [950, 150, 0.5], [2650, 260, 0.12], [3300, 320, 0.07]];

function onda(ctx: BaseAudioContext, f0: number) {
  const n = Math.min(48, Math.floor(7000 / f0));
  const imag = new Float32Array(n + 1);
  for (let k = 1; k <= n; k++) {
    const f = f0 * k;
    imag[k] = (VOCAL.reduce((s, [c, a, p]) => s + p * Math.exp(-(((f - c) / a) ** 2) / 2), 0.05) / Math.sqrt(k)) * (k === 1 ? 1.2 : 1);
  }
  return ctx.createPeriodicWave(new Float32Array(n + 1), imag);
}

/** Resonancia de una nave de piedra: ruido que se apaga, antes en los agudos. */
function sala(ctx: BaseAudioContext, rnd: () => number) {
  const largo = Math.floor(FRECUENCIA * 4.2);
  const b = ctx.createBuffer(2, largo, FRECUENCIA);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let y = 0;
    for (let i = 0; i < largo; i++) {
      const t = i / FRECUENCIA;
      y += ((rnd() * 2 - 1) - y) * (0.55 * Math.exp(-t * 0.9) + 0.05);
      d[i] = y * Math.exp(-t * 1.5) * Math.min(1, t * 60);
    }
  }
  return b;
}

export async function cantar(): Promise<Blob> {
  const rnd = azar(40);
  const ctx = new OfflineAudioContext(2, FRECUENCIA * DURACION, FRECUENCIA);
  const mezcla = ctx.createGain();
  const nave = ctx.createConvolver();
  nave.buffer = sala(ctx, rnd);
  const directo = ctx.createGain(), reflejo = ctx.createGain(), salida = ctx.createDynamicsCompressor();
  directo.gain.value = 0.5;
  reflejo.gain.value = 0.9;
  mezcla.connect(directo).connect(salida);
  mezcla.connect(nave).connect(reflejo).connect(salida);
  salida.connect(ctx.destination);

  const ondas = new Map<number, PeriodicWave>();
  const VOCES = 22;
  const compases = Math.floor((DURACION - 8) / COMPAS);
  for (let v = 0; v < VOCES; v++) {
    const registro = v % 4; // soprano, contralto, tenor, bajo
    const centro = [69, 63, 55, 45][registro] + (rnd() - 0.5) * 3;
    const pan = ctx.createStereoPanner();
    pan.pan.value = (rnd() * 2 - 1) * 0.85;
    const voz = ctx.createGain();
    voz.gain.value = 0.075 * (0.8 + rnd() * 0.4);
    voz.connect(pan).connect(mezcla);
    const vibrato = ctx.createOscillator(), hondura = ctx.createGain();
    vibrato.frequency.value = 4.7 + rnd() * 1.1;
    hondura.gain.value = 7 + rnd() * 7; // centésimas
    vibrato.connect(hondura);
    vibrato.start();
    // Entran de una en una; hay un silencio a dos tercios y vuelven todas a la vez
    const entrada = Math.floor((v / VOCES) * 13);
    let nota = centro;
    for (let c = entrada; c < compases; c++) {
      const silencio = c >= 19 && c < 21 && v > 2;
      if (silencio) continue;
      if (rnd() < 0.14 && c < 19 && c > entrada) continue; // respiran por turnos
      const acorde = ACORDES[c % ACORDES.length];
      const partes = c === compases - 1 ? 1 : rnd() < 0.3 ? 1 : rnd() < 0.7 ? 2 : 3;
      for (let p = 0; p < partes; p++) {
        const grado = registro === 3 && p === 0 ? acorde[0] : acorde[Math.floor(rnd() * 3)];
        let destino = 43 + grado;
        while (destino < nota - 6) destino += 12;
        if (Math.abs(destino - centro) > 8) destino += destino > centro ? -12 : 12;
        nota = destino;
        const t0 = 1.2 + c * COMPAS + (p * COMPAS) / partes + rnd() * 0.12, dura = COMPAS / partes + 0.35;
        if (!ondas.has(nota)) ondas.set(nota, onda(ctx, 440 * 2 ** ((nota - 69) / 12)));
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.setPeriodicWave(ondas.get(nota)!);
        o.frequency.value = 440 * 2 ** ((nota - 69) / 12);
        o.detune.value = (rnd() - 0.5) * 14;
        hondura.connect(o.detune);
        const fuerza = 0.65 + 0.35 * Math.sin((Math.PI * (c - 2)) / 20) ** 2 + (c >= 21 ? 0.35 : 0);
        g.gain.setValueAtTime(0, t0);
        g.gain.linearRampToValueAtTime(fuerza * 0.8, t0 + 0.35);
        g.gain.linearRampToValueAtTime(fuerza, t0 + dura * 0.55);
        g.gain.linearRampToValueAtTime(0, t0 + dura + (c === compases - 1 ? 3 : 0.25));
        o.connect(g).connect(voz);
        o.start(t0);
        o.stop(t0 + dura + (c === compases - 1 ? 3.1 : 0.3));
      }
    }
  }
  return wav(await ctx.startRendering());
}

function wav(b: AudioBuffer) {
  const n = b.length, canales = [b.getChannelData(0), b.getChannelData(1)];
  let pico = 1e-4;
  for (const c of canales) for (const x of c) pico = Math.max(pico, Math.abs(x));
  const d = new DataView(new ArrayBuffer(44 + n * 4));
  const texto = (i: number, s: string) => [...s].forEach((c, k) => d.setUint8(i + k, c.charCodeAt(0)));
  texto(0, 'RIFF'); d.setUint32(4, 36 + n * 4, true); texto(8, 'WAVEfmt ');
  d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 2, true); d.setUint32(24, b.sampleRate, true);
  d.setUint32(28, b.sampleRate * 4, true); d.setUint16(32, 4, true); d.setUint16(34, 16, true); texto(36, 'data'); d.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) d.setInt16(44 + i * 4 + c * 2, (canales[c][i] / pico) * 30000, true);
  return new Blob([d.buffer], { type: 'audio/wav' });
}
