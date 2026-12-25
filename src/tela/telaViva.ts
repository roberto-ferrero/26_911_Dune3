import * as THREE from 'three/webgpu';
import type { Pose } from '../escena/pose';
import { escribirActual, leerActual, type Ajuste } from './ajustes';
import { crearGasa, crearRaso } from './gasa';
import { Melena, type Guias } from './melena';
import { unaTira, vestuario } from './parches';
import { SimuladorTela, TELA_INICIAL, type AjustesTela, type Asentar } from './simulador';
import { Viento } from './viento';

/** Lo que la tela y el pelo necesitan saber de la mujer. */
interface Vestida { pose: Pose; mallas: THREE.BufferGeometry[]; guias: Guias; soltarMelena(hebra: ReturnType<Melena['nodos']>): void }

export interface Medidas { fps: number; tela: number | null; dibujo: number | null; particulas: number }

/** Une simulación, malla y ajustes, y mide lo que cuestan. */
export class TelaViva {
  readonly grupo = new THREE.Group();
  readonly viento = new Viento();
  readonly ajustesTela: AjustesTela = { ...TELA_INICIAL };
  pausada = false;
  sim!: SimuladorTela;
  private melena?: Melena;
  private coraza: Asentar | null = null;

  private mallas: THREE.Mesh[] = [];
  private haciaSol = new THREE.Vector3(0, 1, 0);
  private reloj: THREE.GPUTimer;
  private turno = 0;
  private midiendo = false;
  private fotogramas = 0;
  private transcurrido = 0;
  private medidas: Medidas = { fps: 0, tela: null, dibujo: null, particulas: 0 };

  constructor(private renderer: THREE.WebGPURenderer, private mujer: Vestida, private hilos = 1) {
    this.reloj = new THREE.GPUTimer(renderer);
    this.grupo.name = 'tela-viva';
    this.aplicar(leerActual(), false);
    this.montar(true);
  }

  /** Cambia entre el vestuario completo y una sola tira. */
  montar(completo: boolean) {
    for (const m of this.mallas) {
      this.grupo.remove(m);
      (m.material as THREE.Material).dispose();
    }
    if (this.mallas.length) this.sim.liberar();
    this.melena?.liberar();
    this.sim = new SimuladorTela(completo ? vestuario(this.hilos) : unaTira(), this.viento, this.ajustesTela, this.mujer);
    this.sim.cambiarCabeza(this.coraza);
    this.melena = new Melena(this.mujer.guias, this.mujer.pose, this.viento);
    this.mujer.soltarMelena(this.melena.nodos());
    const luz = { haciaSol: this.haciaSol };
    const { gasa, raso } = this.sim.geometrias;
    this.mallas = [new THREE.Mesh(gasa, crearGasa(this.sim, luz))];
    if (raso.index!.count) this.mallas.push(new THREE.Mesh(raso, crearRaso(this.sim, luz)));
    for (const m of this.mallas) {
      m.frustumCulled = false;
      m.castShadow = true;
      m.renderOrder = m.geometry === gasa ? 2 : 0;
      this.grupo.add(m);
    }
    if (this.mallas[1]) this.mallas[1].receiveShadow = true;
    this.medidas.particulas = this.sim.total;
  }

  /** Con el androide no hay pelo que mover, y el velo se apoya en su coraza. `null` vuelve a la mujer. */
  cambiarCabeza(coraza: Asentar | null) {
    this.coraza = coraza;
    this.sim.cambiarCabeza(coraza);
  }

  ponerSol(leer: (v: THREE.Vector3) => void) { leer(this.haciaSol); }

  /** Un fotograma de tela y de pelo. */
  calcular(dt: number) {
    if (this.sim.avanzar(this.renderer, this.viento, dt) && !this.coraza) this.melena!.avanzar(this.renderer, dt * this.ajustesTela.velocidad);
  }

  /** `real` es el tiempo sin recortar desde el fotograma anterior, para contar fps. */
  avanzar(dt: number, real = dt) {
    if (this.pausada) return;
    this.medir('tela', () => this.calcular(dt));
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

  leerAjustes(nombre: string): Ajuste {
    return structuredClone({ nombre, viento: this.viento.ajustes, focos: this.viento.focos, raton: this.viento.raton, tela: this.ajustesTela });
  }

  aplicar(a: Ajuste, guardar = true) {
    Object.assign(this.viento.ajustes, a.viento);
    Object.assign(this.viento.raton, a.raton);
    Object.assign(this.ajustesTela, a.tela);
    this.viento.focos.splice(0, Infinity, ...structuredClone(a.focos));
    if (guardar) this.guardarAjustes();
  }

  guardarAjustes() { escribirActual(this.leerAjustes('Actual')); }
}
