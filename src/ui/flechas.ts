import * as THREE from 'three/webgpu';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RANGOS } from '../tela/ajustes';
import { vectorDe, type AjustesViento, type Foco, type Viento } from '../tela/viento';

const METROS_POR_MS = 0.1;
const LARGO_MINIMO = 0.15;
const RADIO_AGARRE = 16; // píxeles
const AMBAR = 0xffb347, AZUL = 0x6fc3ff, ELEGIDO = 0xffffff;

interface Flecha {
  helper: THREE.ArrowHelper;
  base: THREE.Mesh;
  punta: THREE.Mesh;
}
interface Agarre { indice: number; parte: 'base' | 'punta'; plano: THREE.Plane; desfase: THREE.Vector3 }

/** El viento general no tiene posición; su flecha se dibuja siempre en este punto. */
const LUGAR_GENERAL = new THREE.Vector3(1.5, 2.5, 0.2);
export const GENERAL = -1;

/**
 * Flechas de viento que se editan arrastrando: la bola de la base mueve el foco
 * y la de la punta cambia la dirección y la fuerza.
 */
export class Flechas {
  readonly grupo = new THREE.Group();
  ver = true;
  /** Foco elegido, o GENERAL. */
  elegida = GENERAL;

  private lista: Flecha[] = [];
  private agarre: Agarre | null = null;
  private rayo = new THREE.Raycaster();

  constructor(
    private elemento: HTMLElement,
    private camara: THREE.PerspectiveCamera,
    orbita: OrbitControls,
    private viento: Viento,
    private alEditar: () => void,
  ) {
    this.grupo.name = 'flechas';
    // En fase de captura, para adelantarse al control de la cámara
    elemento.addEventListener('pointerdown', (e) => {
      const a = e.button === 0 && e.isPrimary ? this.buscar(e) : null;
      if (!a) return;
      e.stopImmediatePropagation();
      elemento.setPointerCapture(e.pointerId);
      orbita.enabled = false;
      this.agarre = a;
      this.elegida = a.indice;
      this.alEditar();
    }, { capture: true });
    elemento.addEventListener('pointermove', (e) => {
      if (this.agarre) this.arrastrar(e, this.agarre);
      else if (e.buttons === 0) elemento.style.cursor = this.buscar(e) ? 'grab' : '';
    });
    const soltar = () => {
      if (!this.agarre) return;
      this.agarre = null;
      orbita.enabled = true;
    };
    elemento.addEventListener('pointerup', soltar);
    elemento.addEventListener('pointercancel', soltar);
  }

  /** Coloca las flechas según los ajustes. Se llama en cada fotograma. */
  actualizar() {
    if (!this.grupo.visible) return;
    const n = this.viento.focos.length + 1;
    while (this.lista.length < n) this.crear();
    this.lista.forEach((f, k) => {
      const existe = k < n;
      f.helper.visible = f.punta.visible = existe;
      f.base.visible = existe && k > 0; // la flecha general no se puede mover de sitio
      if (!existe) return;
      const d = this.datos(k - 1);
      const base = this.base(k - 1);
      const dir = vectorDe(d);
      const largo = LARGO_MINIMO + d.fuerza * METROS_POR_MS;
      f.helper.position.copy(base);
      f.helper.setDirection(dir);
      f.helper.setLength(largo, 0.12, 0.07);
      f.base.position.copy(base);
      f.punta.position.copy(base).addScaledVector(dir, largo);
      const color = k === 0 ? AMBAR : k - 1 === this.elegida ? ELEGIDO : AZUL;
      f.helper.setColor(color);
      for (const b of [f.base, f.punta]) {
        (b.material as THREE.MeshBasicNodeMaterial).color.setHex(color);
        b.scale.setScalar(this.metrosPorPixel(b.position) * 5);
      }
    });
  }

  private datos(i: number): AjustesViento | Foco { return i === GENERAL ? this.viento.ajustes : this.viento.focos[i]; }

  private base(i: number) {
    if (i === GENERAL) return LUGAR_GENERAL.clone();
    const f = this.viento.focos[i];
    return new THREE.Vector3(f.x, f.y, f.z);
  }

  private metrosPorPixel(p: THREE.Vector3) {
    const fondo = p.clone().applyMatrix4(this.camara.matrixWorldInverse).z;
    return (2 * Math.abs(fondo) * Math.tan(THREE.MathUtils.degToRad(this.camara.fov / 2))) / this.elemento.clientHeight;
  }

  private crear() {
    const helper = new THREE.ArrowHelper();
    const bola = () => new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicNodeMaterial());
    const f: Flecha = { helper, base: bola(), punta: bola() };
    for (const o of [helper.line, helper.cone, f.base, f.punta]) {
      const m = o.material as THREE.Material;
      m.depthTest = m.depthWrite = false; // siempre a la vista, aunque la tela pase por delante
      m.transparent = true;
      m.toneMapped = false;
      o.renderOrder = 10;
    }
    this.lista.push(f);
    this.grupo.add(helper, f.base, f.punta);
  }

  private raton(e: PointerEvent) {
    const r = this.elemento.getBoundingClientRect();
    return new THREE.Vector2(e.clientX - r.left, e.clientY - r.top);
  }

  private buscar(e: PointerEvent): Agarre | null {
    if (!this.grupo.visible) return null;
    const { clientWidth: w, clientHeight: h } = this.elemento;
    const m = this.raton(e);
    let mejor: { indice: number; parte: 'base' | 'punta'; punto: THREE.Vector3 } | null = null;
    let cerca = RADIO_AGARRE;
    this.lista.forEach((f, k) => {
      for (const parte of ['base', 'punta'] as const) {
        if (!f[parte].visible) continue;
        const s = f[parte].position.clone().project(this.camara);
        if (s.z > 1) continue;
        const d = Math.hypot(((s.x + 1) / 2) * w - m.x, ((1 - s.y) / 2) * h - m.y);
        if (d < cerca) { cerca = d; mejor = { indice: k - 1, parte, punto: f[parte].position }; }
      }
    });
    if (!mejor) return null;
    const { indice, parte, punto } = mejor as { indice: number; parte: 'base' | 'punta'; punto: THREE.Vector3 };
    // Se arrastra en el plano paralelo a la pantalla que pasa por la bola
    const plano = new THREE.Plane().setFromNormalAndCoplanarPoint(this.camara.getWorldDirection(new THREE.Vector3()), punto);
    const toque = this.proyectar(e, plano);
    return toque && { indice, parte, plano, desfase: punto.clone().sub(toque) };
  }

  private proyectar(e: PointerEvent, plano: THREE.Plane) {
    const { clientWidth: w, clientHeight: h } = this.elemento;
    const m = this.raton(e);
    this.rayo.setFromCamera(new THREE.Vector2((m.x / w) * 2 - 1, 1 - (m.y / h) * 2), this.camara);
    return this.rayo.ray.intersectPlane(plano, new THREE.Vector3());
  }

  private arrastrar(e: PointerEvent, a: Agarre) {
    const p = this.proyectar(e, a.plano)?.add(a.desfase);
    if (!p) return;
    const d = this.datos(a.indice);
    const R = RANGOS.foco;
    const ajustar = (x: number, [min, max]: [number, number], paso: number) => +(Math.round(THREE.MathUtils.clamp(x, min, max) / paso) * paso).toFixed(3);
    if (a.parte === 'base') {
      const f = d as Foco;
      f.x = ajustar(p.x, R.x, 0.01);
      f.y = ajustar(p.y, R.y, 0.01);
      f.z = ajustar(p.z, R.z, 0.01);
    } else {
      p.sub(this.base(a.indice));
      const largo = p.length();
      if (largo > 0.02) {
        d.direccion = ajustar(THREE.MathUtils.radToDeg(Math.atan2(p.x, p.z)), R.direccion, 1);
        d.inclinacion = ajustar(THREE.MathUtils.radToDeg(Math.asin(p.y / largo)), R.inclinacion, 1);
      }
      d.fuerza = ajustar((largo - LARGO_MINIMO) / METROS_POR_MS, R.fuerza, 0.1);
    }
    this.alEditar();
  }
}
