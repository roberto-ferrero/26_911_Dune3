import * as THREE from 'three/webgpu';
import { crearGasa } from './gasa';
import { pruebaDeCarga, unaTira } from './parches';
import { SimuladorTela, TELA_INICIAL, type AjustesTela } from './simulador';
import { VIENTO_INICIAL, Viento, type AjustesViento } from './viento';

const CLAVE = 'dune3.tela';

export interface Medidas { fps: number; tela: number | null; dibujo: number | null; particulas: number }

/** Une simulación, malla y flecha del viento, y mide lo que cuestan. */
export class TelaViva {
  readonly grupo = new THREE.Group();
  readonly viento = new Viento();
  readonly ajustesTela: AjustesTela = { ...TELA_INICIAL };
  pausada = false;
  sim!: SimuladorTela;

  private malla!: THREE.Mesh;
  private haciaSol = new THREE.Vector3(0, 1, 0);
  private flecha = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(1.5, 2.5, 0.2), 0.5, 0xffb347, 0.14, 0.08);
  private reloj: THREE.GPUTimer;
  private turno = 0;
  private midiendo = false;
  private fotogramas = 0;
  private transcurrido = 0;
  private medidas: Medidas = { fps: 0, tela: null, dibujo: null, particulas: 0 };

  constructor(private renderer: THREE.WebGPURenderer) {
    this.reloj = new THREE.GPUTimer(renderer);
    this.grupo.name = 'tela-viva';
    this.grupo.add(this.flecha);
    this.cargarAjustes();
    this.montar(false);
  }

  /** Cambia entre la tira de prueba y la carga completa. */
  montar(carga: boolean) {
    if (this.malla) {
      this.grupo.remove(this.malla);
      (this.malla.material as THREE.Material).dispose();
      this.sim.liberar();
    }
    this.sim = new SimuladorTela(carga ? pruebaDeCarga() : unaTira(), this.viento, this.ajustesTela);
    const { material, haciaSol } = crearGasa(this.sim);
    haciaSol.value = this.haciaSol;
    this.malla = new THREE.Mesh(this.sim.geometria, material);
    this.malla.frustumCulled = false;
    this.malla.castShadow = true;
    this.grupo.add(this.malla);
    this.medidas.particulas = this.sim.total;
  }

  verFlecha(si: boolean) { this.flecha.visible = si; }

  ponerSol(leer: (v: THREE.Vector3) => void) { leer(this.haciaSol); }

  /** `real` es el tiempo sin recortar desde el fotograma anterior, para contar fps. */
  avanzar(dt: number, real = dt) {
    if (this.pausada) return;
    this.medir('tela', () => this.sim.avanzar(this.renderer, this.viento, dt));
    const v = this.viento.general;
    const fuerza = v.length();
    if (fuerza > 0.01) this.flecha.setDirection(v.clone().divideScalar(fuerza));
    this.flecha.setLength(0.12 + fuerza * 0.11, 0.12, 0.07);
    this.fotogramas++;
    this.transcurrido += real;
    if (this.transcurrido >= 1) {
      this.medidas.fps = this.fotogramas / this.transcurrido;
      this.fotogramas = this.transcurrido = 0;
    }
  }

  /** Mide por turnos la simulación y el dibujo: el cronómetro solo admite un tramo a la vez. */
  medir(que: 'tela' | 'dibujo', tarea: () => void) {
    if (que === 'tela') this.turno++;
    const toca = !this.midiendo && this.turno % 20 === (que === 'tela' ? 0 : 10);
    if (!toca) { tarea(); return; }
    this.midiendo = true;
    this.reloj.begin();
    tarea();
    this.reloj.end()
      .then((r) => { if (r && r.delta > 0) this.medidas[que] = this.medidas[que] === null ? r.delta : this.medidas[que]! * 0.7 + r.delta * 0.3; })
      .catch(() => undefined)
      .finally(() => { this.midiendo = false; });
  }

  leerMedidas(): Readonly<Medidas> { return this.medidas; }

  guardarAjustes() {
    try {
      localStorage.setItem(CLAVE, JSON.stringify({ viento: this.viento.ajustes, tela: this.ajustesTela }));
    } catch { /* sin almacenamiento, los ajustes duran lo que la página */ }
  }

  restablecer() {
    Object.assign(this.viento.ajustes, VIENTO_INICIAL);
    Object.assign(this.ajustesTela, TELA_INICIAL);
    this.guardarAjustes();
  }

  private cargarAjustes() {
    try {
      const d = JSON.parse(localStorage.getItem(CLAVE) ?? '{}');
      const copiar = <T extends object>(a: T, de: unknown) => {
        for (const k of Object.keys(a) as (keyof T)[]) {
          const x = (de as T | undefined)?.[k];
          if (typeof x === 'number' && Number.isFinite(x)) a[k] = x;
        }
      };
      copiar<AjustesViento>(this.viento.ajustes, d.viento);
      copiar<AjustesTela>(this.ajustesTela, d.tela);
    } catch { /* ajustes ilegibles: se usan los iniciales */ }
  }
}
