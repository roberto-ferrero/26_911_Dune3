import { leerRecurso } from '../recursos';
import coro from './coro.mp3?url';
import { analizar, type Espectro } from './espectro';

// Grabación local opcional; la carpeta no se sube al repositorio.
const locales = import.meta.glob<string>('../../musica-local/*.{mp3,m4a,aac,ogg,opus,flac,wav}', { eager: true, query: '?url', import: 'default' });

const PROVISIONAL = 'Coro provisional';

/** El archivo elegido se guarda en este navegador, para no pedirlo cada vez. */
function almacen<T>(modo: IDBTransactionMode, tarea: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  return new Promise((listo) => {
    try {
      const abrir = indexedDB.open('dune3', 1);
      abrir.onupgradeneeded = () => abrir.result.createObjectStore('musica');
      abrir.onerror = () => listo(null);
      abrir.onsuccess = () => {
        const p = tarea(abrir.result.transaction('musica', modo).objectStore('musica'));
        p.onsuccess = () => { listo(p.result); abrir.result.close(); };
        p.onerror = () => { listo(null); abrir.result.close(); };
      };
    } catch { listo(null); }
  });
}

/** La música de fondo y su espectro. */
export class Musica {
  nombre = PROVISIONAL;
  provisional = true;
  espectro: Espectro | null = null;
  /** Avisa cuando cambia la pieza, su estado o un error. */
  alCambiar = () => {};
  error = '';
  cargando = false;

  private audio = new Audio();
  private url = '';
  private turno = 0;
  private presencia = 0;

  constructor(volumen: number) {
    this.audio.preload = 'auto';
    this.audio.volume = volumen;
    for (const e of ['play', 'pause', 'ended']) this.audio.addEventListener(e, () => this.alCambiar());
  }

  get lista() { return this.espectro !== null; }
  get suena() { return !this.audio.paused && !this.audio.ended; }
  get acabada() { return this.audio.ended; }
  get tiempo() { return this.audio.currentTime; }
  set tiempo(t: number) { this.audio.currentTime = t; }
  get volumen() { return this.audio.volume; }
  set volumen(v: number) { this.audio.volume = v; }

  /** Carga la grabación guardada, o la de la carpeta local, o el coro provisional. */
  async preparar() {
    const guardada = await almacen<File>('readonly', (s) => s.get('archivo'));
    if (guardada && await this.poner(guardada, guardada.name, false)) return;
    const [ruta, url] = Object.entries(locales)[0] ?? [];
    if (url) {
      const datos = await leerRecurso(url).catch(() => null);
      if (datos && await this.poner(new Blob([datos]), ruta!.split('/').pop()!, false)) return;
    }
    await this.ponerProvisional();
  }

  private async ponerProvisional() {
    const turno = this.turno;
    const datos = await leerRecurso(coro);
    if (turno === this.turno) await this.poner(new Blob([datos], { type: 'audio/mpeg' }), PROVISIONAL, true);
  }

  async elegir(f: File) {
    if (await this.poner(f, f.name, false)) void almacen('readwrite', (s) => s.put(f, 'archivo'));
  }

  async olvidar() {
    await almacen('readwrite', (s) => s.delete('archivo'));
    this.turno++;
    await this.ponerProvisional();
  }

  private async poner(b: Blob, nombre: string, provisional: boolean) {
    const turno = ++this.turno;
    this.cargando = true;
    this.error = '';
    this.alCambiar();
    try {
      const espectro = await analizar(await b.arrayBuffer());
      if (turno !== this.turno) return true;
      this.audio.pause();
      if (this.url) URL.revokeObjectURL(this.url);
      this.url = URL.createObjectURL(b);
      this.audio.src = this.url;
      Object.assign(this, { espectro, nombre, provisional });
      return true;
    } catch {
      this.error = 'Este navegador no puede leer ese archivo de audio. Prueba con MP3 o WAV.';
      return false;
    } finally {
      if (turno === this.turno) this.cargando = false;
      this.alCambiar();
    }
  }

  async tocar() {
    try {
      await this.audio.play();
      this.error = '';
    } catch {
      this.error = 'El navegador no ha dejado sonar la música. Pulsa otra vez.';
      this.alCambiar();
    }
  }

  parar() { this.audio.pause(); }

  /** Cuánto se nota la música, con entrada y salida suaves. */
  avanzar(dt: number) {
    const destino = this.suena ? 1 : 0;
    this.presencia += (destino - this.presencia) * (1 - Math.exp(-dt / 0.8));
    if (this.presencia < 0.002) this.presencia = 0;
    return this.presencia;
  }
}
