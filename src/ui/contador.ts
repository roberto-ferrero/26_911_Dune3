const CLAVE = 'dune3.contador';

/** Fotogramas por segundo y milisegundos de cada uno, en una esquina. Con la tecla F se oculta. */
export class Contador {
  private caja = document.createElement('p');
  private tiempo = 0;
  private cuenta = 0;
  private visto = true;
  /** Avisa cuando se enseña o se oculta con el teclado. */
  alCambiar = () => {};

  constructor() {
    try { this.visto = localStorage.getItem(CLAVE) !== 'no'; } catch { /* sin almacenamiento se ve siempre */ }
    this.caja.className = 'contador';
    this.caja.hidden = !this.visto;
    this.caja.setAttribute('aria-label', 'Fotogramas por segundo');
    document.body.append(this.caja);
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.key.toLowerCase() !== 'f') return;
      this.visible = !this.visible;
      this.alCambiar();
    });
  }

  get visible() { return this.visto; }
  set visible(si: boolean) {
    this.visto = si;
    this.caja.hidden = !si;
    try { localStorage.setItem(CLAVE, si ? 'si' : 'no'); } catch { /* sin almacenamiento no se recuerda */ }
  }

  /** `real` es el tiempo sin recortar desde el fotograma anterior. */
  contar(real: number) {
    this.tiempo += real;
    this.cuenta++;
    if (this.tiempo < 0.5) return;
    const fps = this.cuenta / this.tiempo;
    this.caja.textContent = `${Math.round(fps)} fps · ${(1000 / fps).toFixed(1).replace('.', ',')} ms`;
    this.tiempo = this.cuenta = 0;
  }
}
