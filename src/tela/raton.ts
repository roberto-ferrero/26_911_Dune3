import * as THREE from 'three/webgpu';
import type { Viento } from './viento';

/** Centro aproximado de las telas; el cursor se proyecta un poco por delante. */
const CENTRO = new THREE.Vector3(0, 1.45, 0);
const DELANTE = 0.8;

/** Acerca `a` hacia `b` con un tiempo de respuesta `tau`, sin depender de los fps. */
const hacia = (a: number, b: number, tau: number, dt: number) => a + (b - a) * (1 - Math.exp(-dt / tau));

/**
 * Convierte el cursor, o el dedo, en un punto de la escena del que sale viento.
 * Mientras se orbita la cámara o el cursor está fuera de la vista, el soplo se apaga.
 */
export class Raton {
  readonly punto = new THREE.Vector3();
  presencia = 0;

  private x = 0;
  private y = 0;
  private recorrido = 0; // en altos de pantalla desde el último fotograma
  private dentro = false;
  private impulso = 0;
  private rayo = new THREE.Raycaster();
  private plano = new THREE.Plane();

  constructor(private elemento: HTMLElement, private camara: THREE.PerspectiveCamera, private viento: Viento) {
    const mover = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      const arrastra = e.pointerType !== 'touch' && e.buttons !== 0;
      const r = elemento.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (this.dentro) this.recorrido += Math.hypot(x - this.x, y - this.y) / r.height;
      this.x = x;
      this.y = y;
      this.dentro = !arrastra;
    };
    const salir = () => { this.dentro = false; };
    elemento.addEventListener('pointermove', mover);
    elemento.addEventListener('pointerdown', mover);
    elemento.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') salir(); else mover(e); });
    elemento.addEventListener('pointercancel', salir);
    elemento.addEventListener('pointerleave', salir);
    addEventListener('blur', salir);
  }

  avanzar(dt: number) {
    if (dt <= 0) return;
    const destino = this.proyectar();
    const activo = this.dentro && destino !== null;
    if (destino) {
      if (this.presencia < 0.02) this.punto.copy(destino);
      else this.punto.lerp(destino, 1 - Math.exp(-dt / 0.09));
    }
    // Entra deprisa y se va despacio, para que las telas recuperen su vuelo sin golpe
    this.presencia = hacia(this.presencia, activo ? 1 : 0, activo ? 0.25 : 0.9, dt);
    const rapidez = Math.min(1.2, this.recorrido / dt / 2.5);
    this.recorrido = 0;
    this.impulso = hacia(this.impulso, rapidez, rapidez > this.impulso ? 0.06 : 0.45, dt);
    this.viento.soplarRaton(this.punto, this.presencia, this.impulso);
  }

  private proyectar(): THREE.Vector3 | null {
    const { clientWidth: w, clientHeight: h } = this.elemento;
    const n = this.camara.position.clone().sub(CENTRO).normalize();
    this.plano.setFromNormalAndCoplanarPoint(n, CENTRO.clone().addScaledVector(n, DELANTE));
    this.camara.updateMatrixWorld();
    this.rayo.setFromCamera(new THREE.Vector2((this.x / w) * 2 - 1, 1 - (this.y / h) * 2), this.camara);
    return this.rayo.ray.intersectPlane(this.plano, new THREE.Vector3());
  }
}
