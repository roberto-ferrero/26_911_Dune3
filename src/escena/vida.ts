import * as THREE from 'three/webgpu';

/** Ruido suave de una dimensión, de -1 a 1, con dos octavas. Cada semilla es una señal distinta. */
function ruido(t: number, semilla: number) {
  const azar = (n: number) => { const s = Math.sin(n * 127.1 + semilla * 311.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };
  const una = (x: number) => { const i = Math.floor(x), f = x - i, k = f * f * f * (f * (f * 6 - 15) + 10); return azar(i) * (1 - k) + azar(i + 1) * k; };
  return una(t) * 0.72 + una(t * 2.13 + 9.7) * 0.28;
}
const paso = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Giro en grados: cabeceo (x), guiñada (y) y ladeo (z), en los ejes de la escena. */
type Giro = [x: number, y: number, z: number];

/**
 * Lo que distingue a una persona quieta de una estatua: respira, reparte el peso,
 * corrige el equilibrio, parpadea y mira. Nada se repite con un periodo fijo.
 */
export class Vida {
  /** Aire en los pulmones, de 0 a 1. */
  aire = 0;
  /** Párpados: 0 abiertos, 1 cerrados. */
  parpado = 1;
  boca = 0;
  /** Mirada respecto a la cabeza, en grados: hacia su izquierda y hacia arriba. */
  readonly mirada = new THREE.Vector2();
  /** Empuje del viento sobre los brazos, en m/s. */
  readonly viento = new THREE.Vector3();

  private t = 40; // evita el arranque del ruido en un nudo
  private fase = 0.1;
  private hondura = 1;
  private gestoAntes = 0;
  private subida = 0;
  private parpadeo = -1;
  private proximo = 3;
  private salto = 0;
  private fija = new THREE.Vector2();
  private rafaga = new THREE.Vector3();

  avanzar(dt: number, gesto: number) {
    this.t += dt;
    const t = this.t;
    // --- respiración: inspira en algo más de un tercio del ciclo, suelta despacio y descansa
    const antes = this.fase;
    this.fase += dt * (0.2 + 0.05 * gesto + 0.025 * ruido(t * 0.11, 1));
    if (Math.floor(this.fase) !== Math.floor(antes)) this.hondura = 0.8 + 0.3 * Math.abs(ruido(t, 2)) + (gesto < 0.4 ? 0.1 : 0);
    const f = this.fase % 1;
    const ciclo = f < 0.38 ? paso(0, 0.38, f) : 1 - paso(0.4, 0.92, f);
    // Al alzar los brazos el pecho se llena y se queda más abierto
    const rapidez = dt > 0 ? (gesto - this.gestoAntes) / dt : 0;
    this.gestoAntes = gesto;
    this.subida += (rapidez - this.subida) * (1 - Math.exp(-dt / 0.45));
    this.aire = Math.min(1.35, ciclo * this.hondura * (1 - 0.35 * Math.min(1, Math.abs(this.subida) * 9)) + Math.min(0.7, Math.max(0, this.subida) * 8) + 0.12 * gesto);
    this.boca = -0.45 + 0.4 * paso(0.02, 0.3, gesto) * (1 - 0.6 * paso(0.75, 1, gesto)) + 0.12 * Math.max(0, this.aire - 0.45);

    // --- párpados: cerrados en reposo, se abren con las primeras voces y luego parpadea
    this.proximo -= dt;
    if (this.proximo < 0 && gesto > 0.3) {
      this.parpadeo = 0;
      const r = Math.random();
      this.proximo = r < 0.14 ? 0.42 : 2.2 + r * 5; // a veces, dos seguidos
    }
    let cierre = 0;
    if (this.parpadeo >= 0) {
      this.parpadeo += dt;
      cierre = this.parpadeo < 0.08 ? this.parpadeo / 0.08 : this.parpadeo < 0.11 ? 1 : 1 - paso(0.11, 0.32, this.parpadeo);
      if (this.parpadeo > 0.32) this.parpadeo = -1;
    }
    const reposo = 1 - paso(0.04, 0.26, gesto) * 0.87;
    this.parpado = Math.max(cierre, reposo + 0.03 * ruido(t * 0.5, 3));

    // --- mirada: fija un punto, salta a otro cercano, y compensa el vaivén de la cabeza
    this.salto -= dt;
    if (this.salto < 0) {
      this.salto = 0.7 + Math.random() * 2.6;
      this.fija.set((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 4);
    }
    const cabeza = this.giro('head', gesto), cuello = this.giro('neck01', gesto);
    this.mirada.x += (this.fija.x - cabeza[1] - cuello[1] - this.mirada.x) * (1 - Math.exp(-dt / 0.022));
    this.mirada.y += (this.fija.y + cabeza[0] + cuello[0] - this.mirada.y) * (1 - Math.exp(-dt / 0.022));

    this.rafaga.lerp(this.viento, 1 - Math.exp(-dt / 0.5));
  }

  /** Dilatación del tórax con el aire, en los ejes de la escena. */
  torax(destino: THREE.Vector3) { return destino.set(1 + 0.012 * this.aire, 1 + 0.004 * this.aire, 1 + 0.034 * this.aire); }

  /** Giro que se suma a un hueso sobre la pose. */
  giro(hueso: string, gesto: number): Giro {
    const t = this.t, a = this.aire, n = ruido;
    // Balanceo del cuerpo: el tobillo corrige sin parar y, cada tanto, el peso cambia de pierna
    const peso = n(t * 0.085, 10), lado = 0.38 * peso + 0.16 * n(t * 0.37, 11), fondo = 0.3 * n(t * 0.19, 12) + 0.13 * n(t * 0.61, 13);
    const S = hueso.endsWith('.L') ? 1 : -1, s = S > 0 ? 0 : 50;
    const base = hueso.replace(/\.[LR]$/, '');
    const reposo = 1 - gesto;
    const v = this.rafaga;
    switch (base) {
      case 'cuerpo': return [fondo, 0.5 * n(t * 0.07, 14), -lado];
      // La espalda compensa: la cabeza se mueve menos que las caderas
      case 'spine03': return [-0.55 * fondo - 0.35 * a, 0.5 * n(t * 0.13, 15), 1.15 * lado + 0.35 * n(t * 0.16, 16)];
      case 'spine01': return [-0.25 * fondo - 0.75 * a, 0.7 * n(t * 0.12, 17), 0.35 * lado + 0.4 * n(t * 0.15, 18)];
      case 'neck01': return [0.55 * a + 0.9 * n(t * 0.17, 20), 1.6 * n(t * 0.1, 21) + 1.5 * reposo, -0.7 * lado + 1.1 * n(t * 0.12, 22)];
      case 'neck02': return [0.2 * a, 0.8 * n(t * 0.14, 23), 0.5 * n(t * 0.18, 24)];
      case 'head': return [0.35 * a + 1.3 * n(t * 0.21, 25) + 0.4 * n(t * 0.7, 26), 2.3 * n(t * 0.13, 27) + 2.5 * reposo + 1.5 * gesto, 1.5 * n(t * 0.14, 28) + 2.2 * reposo - 1.8 * gesto];
      // Los hombros suben al inspirar
      case 'clavicle': return [0, 0.5 * n(t * 0.2, 30 + s), S * (1.5 * a + 0.5 * n(t * 0.16, 31 + s))];
      case 'upperarm01': return [
        1.1 * n(t * 0.23, 32 + s), 1.2 * n(t * 0.19, 33 + s) + gesto * S * -0.5 * v.z,
        S * (0.35 * a * (0.3 + gesto) + 1.5 * n(t * 0.17, 34 + s) * (0.35 + 0.65 * gesto) + gesto * 0.5 * v.y) + 0.25 * gesto * v.x];
      case 'lowerarm01': return [1.4 * n(t * 0.27, 35 + s), 1.5 * n(t * 0.24, 36 + s) + gesto * S * -0.7 * v.z, S * (1.6 * n(t * 0.21, 37 + s) + gesto * 0.8 * v.y)];
      // La mano va a remolque del brazo mientras sube
      case 'wrist': return [1.8 * n(t * 0.33, 38 + s), 2.2 * n(t * 0.29, 39 + s), S * (2.4 * n(t * 0.31, 40 + s) - 130 * this.subida * (0.4 + 0.6 * reposo))];
      default: return [0, 0, 0];
    }
  }

  /** Flexión de un dedo, en grados: de 1, el pulgar, a 5; `falange` 1 o 2. */
  dedo(lado: 'L' | 'R', dedo: number, falange: number, gesto: number) {
    const s = lado === 'L' ? 0 : 50, t = this.t;
    // La ola pasa del meñique al índice
    const mano = 3.2 * ruido(t * 0.3 - dedo * 0.13, 60 + s), propio = 2.2 * ruido(t * 0.42, 61 + s + dedo);
    return (mano + propio + 1.2 * this.aire * (gesto - 0.5) - 60 * this.subida * (dedo / 5)) * (falange === 1 ? 1 : 1.25);
  }
}
