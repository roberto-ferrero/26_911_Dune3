import * as THREE from 'three/webgpu';
import './ui/estilo.css';
import { ControlCamara } from './camara/controlCamara';
import { ENCUADRES_FIJOS } from './camara/encuadres';
import { crearFachada } from './escena/fachada';
import { crearLuz } from './escena/luz';
import { crearManiqui, crearTelasProvisionales } from './escena/mujer';
import { crearMultitud } from './escena/multitud';
import { crearPlataforma } from './escena/plataforma';
import { crearPlaza } from './escena/plaza';
import { crearPanel } from './ui/panel';

async function iniciar() {
  const params = new URLSearchParams(location.search);
  const contenedor = document.querySelector<HTMLDivElement>('#vista')!;

  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: params.has('webgl') });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  await renderer.init();
  contenedor.append(renderer.domElement);

  const escena = new THREE.Scene();
  const luz = crearLuz(escena);
  const telas = crearTelasProvisionales();
  const multitud = crearMultitud(Number(params.get('densidad')) || 1);
  escena.add(crearPlaza(), crearFachada(), crearPlataforma(), crearManiqui(), telas, multitud.grupo);

  // Solo se dibuja cuando algo cambia: la maqueta está quieta.
  let sucio = true;
  const pedir = () => { sucio = true; };
  const control = new ControlCamara(renderer.domElement, pedir, () => panel.marcar(null));

  const panel = crearPanel({
    control,
    luz,
    capas: { telas, multitud: multitud.grupo },
    esWebGPU: (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true,
    personas: multitud.personas,
    pedir,
    recolocar,
    capturar() {
      control.actualizar(0);
      renderer.render(escena, control.camara);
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

  const inicial = ENCUADRES_FIJOS.find((e) => e.id === params.get('encuadre')) ?? ENCUADRES_FIJOS[0];
  panel.elegir(inicial, true);

  let antes = performance.now();
  renderer.setAnimationLoop((ahora: number) => {
    const dt = Math.min(0.05, Math.max(0, (ahora - antes) / 1000));
    antes = ahora;
    const activo = control.actualizar(dt);
    if (!activo && !sucio) return;
    sucio = false;
    panel.refrescar();
    luz.ajustarSombras(control.camara.position.length());
    renderer.render(escena, control.camara);
  });
}

iniciar().catch((error: unknown) => {
  console.error(error);
  const aviso = document.createElement('p');
  aviso.className = 'fallo';
  aviso.textContent = 'No se ha podido iniciar la vista 3D. Prueba con una versión reciente de Chrome o Edge y comprueba que la aceleración gráfica esté activada.';
  document.body.append(aviso);
});
