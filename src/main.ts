import * as THREE from 'three/webgpu';
import './ui/estilo.css';
import { ControlCamara } from './camara/controlCamara';
import { ENCUADRES_FIJOS } from './camara/encuadres';
import { crearFachada } from './escena/fachada';
import { alFondo } from './escena/capas';
import { completarAo } from './escena/materiales';
import { actualizarSombraLejana } from './escena/sombraLejana';
import { crearLuz } from './escena/luz';
import { crearMujer, crearTelasProvisionales } from './escena/mujer';
import { crearMultitud } from './escena/multitud';
import { crearPlataforma } from './escena/plataforma';
import { crearPlaza } from './escena/plaza';
import { Raton } from './tela/raton';
import { crearImagen } from './escena/imagen';
import { TelaViva } from './tela/telaViva';
import { Flechas } from './ui/flechas';
import { crearPanel } from './ui/panel';

async function iniciar() {
  const params = new URLSearchParams(location.search);
  const contenedor = document.querySelector<HTMLDivElement>('#vista')!;

  const renderer = new THREE.WebGPURenderer({ antialias: true, reversedDepthBuffer: true, forceWebGL: params.has('webgl') });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.22;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  await renderer.init();
  contenedor.append(renderer.domElement);

  const escena = new THREE.Scene();
  const luz = crearLuz(escena, renderer);
  const mujer = await crearMujer();
  const telas = crearTelasProvisionales();
  const multitud = crearMultitud(Number(params.get('densidad')) || 1);
  const plaza = crearPlaza();
  escena.add(alFondo(plaza.grupo), crearFachada(), crearPlataforma(), mujer.grupo, telas, alFondo(multitud.grupo));
  completarAo(escena);

  // La simulación escribe en posiciones arbitrarias de la memoria, algo que WebGL 2 no permite.
  const esWebGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  const tela = esWebGPU ? new TelaViva(renderer) : null;
  if (tela) {
    escena.add(tela.grupo);
    telas.visible = false;
  }

  const imagen = crearImagen(renderer, escena);

  // Con la tela en pausa, solo se dibuja cuando algo cambia.
  let sucio = true;
  const pedir = () => { sucio = true; };
  const control = new ControlCamara(renderer.domElement, pedir, () => panel.marcar(null));
  const raton = tela && new Raton(renderer.domElement, control.camara, tela.viento);
  const flechas = tela && new Flechas(renderer.domElement, control.camara, control.orbita, tela.viento, () => panel.vientoEditado());
  if (flechas) {
    escena.add(flechas.grupo);
    control.orbita.touches.ONE = null; // un dedo sopla; dos mueven la cámara
    control.orbita.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
  }
  if (params.has('prueba')) Object.assign(window, { prueba: { tela, renderer, raton, control } });

  const panel = crearPanel({
    control,
    luz,
    capas: { telas, multitud: multitud.grupo },
    tela: tela && flechas && { viva: tela, flechas },
    personas: multitud.personas,
    pedir,
    recolocar,
    capturar() {
      control.actualizar(0);
      const conFlechas = flechas?.grupo.visible;
      if (flechas) flechas.grupo.visible = false; // la captura sale limpia
      imagen.dibujar(control.camara);
      if (flechas) flechas.grupo.visible = conFlechas!;
      const { x, y, ancho, alto } = control.marco;
      const k = renderer.getPixelRatio();
      const c = document.createElement('canvas');
      c.width = Math.round(ancho * k);
      c.height = Math.round(alto * k);
      c.getContext('2d')!.drawImage(renderer.domElement, x * k, y * k, ancho * k, alto * k, 0, 0, c.width, c.height);
      return c;
    },
  });

  function recolocar() {
    const w = innerWidth, h = panel.altoVista();
    renderer.setSize(w, h);
    control.redimensionar(w, h, panel.zonaUtil(w, h));
    panel.colocarMarco(control.marco);
    pedir();
  }
  addEventListener('resize', recolocar);
  recolocar();

  const inicial = ENCUADRES_FIJOS.find((e) => e.id === params.get('encuadre')) ?? ENCUADRES_FIJOS.find((e) => e.id === 'vestuario')!;
  panel.elegir(inicial, true);

  let antes = performance.now();
  renderer.setAnimationLoop((ahora: number) => {
    const real = Math.max(0, (ahora - antes) / 1000);
    const dt = Math.min(0.05, real);
    antes = ahora;
    const activo = control.actualizar(dt);
    tela?.ponerSol(luz.haciaSol);
    luz.haciaSol(mujer.haciaSol);
    if (!multitud.haciaSol.equals(mujer.haciaSol)) {
      multitud.haciaSol.copy(mujer.haciaSol);
      actualizarSombraLejana(renderer, [plaza.volumenes], mujer.haciaSol);
    }
    if (tela) mujer.soplo.copy(tela.viento.sobreElPelo);
    raton?.avanzar(dt);
    tela?.avanzar(dt, real);
    if (!activo && !sucio && (!tela || tela.pausada)) return;
    sucio = false;
    panel.refrescar();
    if (flechas) {
      flechas.grupo.visible = flechas.ver && !panel.oculto;
      flechas.actualizar();
    }
    luz.ajustarSombras(control.camara.position.length());
    multitud.ajustarDetalle(control.camara.position);
    const dibujar = () => imagen.dibujar(control.camara);
    if (tela) tela.medir('dibujo', dibujar);
    else dibujar();
  });
}

iniciar().catch((error: unknown) => {
  console.error(error);
  const aviso = document.createElement('p');
  aviso.className = 'fallo';
  aviso.textContent = 'No se ha podido iniciar la vista 3D. Prueba con una versión reciente de Chrome o Edge y comprueba que la aceleración gráfica esté activada.';
  document.body.append(aviso);
});
