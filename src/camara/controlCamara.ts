import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FORMATOS, type Encuadre, type Vec3 } from './encuadres';

const SENSOR = 36;

export interface Marco { x: number; y: number; ancho: number; alto: number }

/** Cámara libre: orbitar, desplazar, volar con teclado, focal, giro y formato. */
export class ControlCamara {
  readonly camara = new THREE.PerspectiveCamera(30, 1, 0.1, 9000);
  readonly orbita: OrbitControls;
  focal = 50;
  giro = 0;
  formato = '16:9';
  /** Durante la función el marco ocupa toda la pantalla. */
  completa = false;
  /** Aparta la figura del centro, en fracción del ancho: en la portada deja sitio al título. */
  aparte = 0;
  marco: Marco = { x: 0, y: 0, ancho: 1, alto: 1 };

  private teclas = new Set<string>();
  private viaje: { t: number; de: Encuadre; a: Encuadre } | null = null;
  private lienzo = { ancho: 1, alto: 1 };

  constructor(elemento: HTMLElement, private alCambiar: () => void, private alMover: () => void) {
    this.orbita = new OrbitControls(this.camara, elemento);
    this.orbita.zoomSpeed = 0.7;
    this.orbita.minDistance = 0.4;
    this.orbita.maxDistance = 5000;
    this.orbita.addEventListener('change', alCambiar);
    this.orbita.addEventListener('start', () => { this.viaje = null; this.alMover(); });

    const escribiendo = (e: KeyboardEvent) => e.target instanceof HTMLInputElement && e.target.type === 'text';
    addEventListener('keydown', (e) => {
      if (escribiendo(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^Key[WASDQE]$/.test(e.code)) {
        this.teclas.add(e.code);
        this.viaje = null;
        this.alMover();
        alCambiar();
      }
    });
    addEventListener('keyup', (e) => this.teclas.delete(e.code));
    addEventListener('blur', () => this.teclas.clear());
  }

  redimensionar(ancho: number, alto: number, util: Marco) {
    this.lienzo = { ancho, alto };
    this.camara.aspect = ancho / alto;
    const f = this.completa ? util.ancho / util.alto : FORMATOS[this.formato];
    const w = Math.min(util.ancho, util.alto * f);
    const h = w / f;
    this.marco = { x: util.x + (util.ancho - w) / 2, y: util.y + (util.alto - h) / 2, ancho: w, alto: h };
    this.aplicarOptica();
  }

  /** La focal se refiere al ancho del marco, no al de la ventana. */
  aplicarOptica() {
    const { ancho, alto } = this.lienzo;
    const m = this.marco;
    const mitad = SENSOR / 2 / this.focal; // tangente del semiángulo horizontal
    this.camara.fov = THREE.MathUtils.radToDeg(2 * Math.atan((mitad * alto) / m.ancho));
    // Centra la óptica en el marco aunque los paneles lo desplacen
    this.camara.setViewOffset(ancho, alto, ancho / 2 - (m.x + m.ancho * (0.5 + this.aparte)), alto / 2 - (m.y + m.alto / 2), ancho, alto);
    this.camara.updateProjectionMatrix();
    this.alCambiar();
  }

  actual(nombre: string): Encuadre {
    const r = (v: THREE.Vector3): Vec3 => v.toArray().map((n) => +n.toFixed(3)) as Vec3;
    return {
      id: crypto.randomUUID(), nombre, posicion: r(this.camara.position), objetivo: r(this.orbita.target),
      focal: +this.focal.toFixed(1), giro: +this.giro.toFixed(2), formato: this.formato,
    };
  }

  ir(e: Encuadre, inmediato = false) {
    this.viaje = inmediato ? null : { t: 0, de: this.actual(''), a: e };
    if (inmediato) this.poner(e, e, 1);
    this.alCambiar();
  }

  /** Coloca la cámara sin transición, para un movimiento que se calcula en cada fotograma. */
  seguir(posicion: THREE.Vector3, objetivo: THREE.Vector3, focal: number, giro: number) {
    this.viaje = null;
    this.camara.position.copy(posicion);
    this.orbita.target.copy(objetivo);
    this.focal = focal;
    this.giro = giro;
    this.aplicarOptica();
  }

  private poner(de: Encuadre, a: Encuadre, k: number) {
    const L = THREE.MathUtils.lerp;
    this.camara.position.fromArray(de.posicion).lerp(new THREE.Vector3(...a.posicion), k);
    this.orbita.target.fromArray(de.objetivo).lerp(new THREE.Vector3(...a.objetivo), k);
    this.focal = Math.exp(L(Math.log(de.focal), Math.log(a.focal), k));
    this.giro = L(de.giro, a.giro, k);
    this.aplicarOptica();
  }

  /** Devuelve true mientras quede movimiento por dibujar. */
  actualizar(dt: number): boolean {
    let activo = false;
    if (this.viaje) {
      const v = this.viaje;
      v.t = Math.min(1, v.t + dt / 0.9);
      this.poner(v.de, v.a, v.t * v.t * (3 - 2 * v.t));
      if (v.t >= 1) this.viaje = null;
      activo = true;
    }
    if (this.teclas.size) {
      const dist = this.camara.position.distanceTo(this.orbita.target);
      const vel = THREE.MathUtils.clamp(dist * 0.6, 0.6, 220) * dt;
      const eje = (a: string, b: string) => (this.teclas.has(a) ? 1 : 0) - (this.teclas.has(b) ? 1 : 0);
      const d = new THREE.Vector3(eje('KeyD', 'KeyA'), 0, eje('KeyS', 'KeyW')).applyQuaternion(this.camara.quaternion);
      d.y += eje('KeyE', 'KeyQ');
      d.multiplyScalar(vel);
      this.camara.position.add(d);
      this.orbita.target.add(d);
      activo = true;
    }
    this.orbita.update();
    this.camara.rotateZ(THREE.MathUtils.degToRad(this.giro));
    return activo;
  }
}
