import * as THREE from 'three/webgpu';
import './ui/estilo.css';
import { Ritmo, elegirCalidad } from './calidad';
import { ControlCamara } from './camara/controlCamara';
import { ENCUADRES_FIJOS } from './camara/encuadres';
import { Orbita } from './camara/orbita';
import { alFondo } from './escena/capas';
import { crearFachada } from './escena/fachada';
import { crearImagen } from './escena/imagen';
import { crearLuz } from './escena/luz';
import { completarAo } from './escena/materiales';
import { crearMujer, crearTelasProvisionales, elegirFigura, type IdFigura } from './escena/mujer';
import { crearMultitud } from './escena/multitud';
import { crearPlataforma } from './escena/plataforma';
import { crearPlaza } from './escena/plaza';
import { actualizarSombraLejana } from './escena/sombraLejana';
import { Funcion } from './experiencia/funcion';
import { leerOpciones } from './experiencia/opciones';
import { Musica } from './musica/musica';
import { Raton } from './tela/raton';
import { TelaViva } from './tela/telaViva';
import { Contador } from './ui/contador';
import { Flechas } from './ui/flechas';
import { crearPanel } from './ui/panel';
import { anunciar, crearPortada } from './ui/portada';

const fotograma = () => new Promise((r) => requestAnimationFrame(r));

async function iniciar() {
  const params = new URLSearchParams(location.search);
  const contenedor = document.querySelector<HTMLDivElement>('#vista')!;
  const calidad = elegirCalidad(params.get('calidad'));
  // Con un encuadre en la dirección se entra directamente al editor
  const enEditor = params.has('encuadre') || params.has('editor');

  const renderer = new THREE.WebGPURenderer({ antialias: true, reversedDepthBuffer: true, forceWebGL: params.has('webgl') });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.3;
  const ritmo = new Ritmo();
  const ajustarPixeles = () => renderer.setPixelRatio(Math.min(devicePixelRatio, calidad.pixeles) * ritmo.escala);
  ajustarPixeles();
  await renderer.init();
  contenedor.append(renderer.domElement);

  anunciar('Esculpiendo la figura', 0.15);
  const escena = new THREE.Scene();
  const luz = crearLuz(escena, renderer, calidad.sombra);
  const mujer = await crearMujer(calidad.pelo);
  anunciar('Llenando la plaza', 0.35);
  await fotograma();
  const telas = crearTelasProvisionales();
  const multitud = crearMultitud(Number(params.get('densidad')) || calidad.densidad);
  const plaza = crearPlaza();
  escena.add(alFondo(plaza.grupo), crearFachada(), crearPlataforma(), mujer.grupo, telas, alFondo(multitud.grupo));
  completarAo(escena);
  anunciar('Cosiendo las telas', 0.55);
  await fotograma();

  // La simulación escribe en posiciones arbitrarias de la memoria, algo que WebGL 2 no permite.
  const esWebGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  const tela = esWebGPU ? new TelaViva(renderer, mujer, calidad.hilos) : null;
  if (tela) {
    escena.add(tela.grupo);
    telas.visible = false;
  }
  const ponerFigura = async (id: IdFigura) => {
    await mujer.ponerFigura(id);
    tela?.descubrir(mujer.figura === 'androide');
  };
  await ponerFigura(elegirFigura(params.get('figura'))).catch(console.error); // si falla, se queda la mujer

  const imagen = crearImagen(renderer, escena, calidad.muestras);

  // Con la tela en pausa, solo se dibuja cuando algo cambia.
  let sucio = true;
  const pedir = () => { sucio = true; };
  let volver = 0; // cuándo recupera la cámara su órbita si se ha movido durante la función
  const control = new ControlCamara(renderer.domElement, pedir, () => {
    if (orbita.activa && funcion.modo !== 'editor') volver = performance.now() + 6000;
    orbita.apagar();
    panel.marcar(null);
  });
  const orbita = new Orbita(control);
  const raton = tela && new Raton(renderer.domElement, control.camara, tela.viento);
  const flechas = tela && new Flechas(renderer.domElement, control.camara, control.orbita, tela.viento, () => panel.vientoEditado());
  if (flechas) {
    escena.add(flechas.grupo);
    control.orbita.touches.ONE = null; // un dedo sopla; dos mueven la cámara
    control.orbita.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
  }

  const opciones = leerOpciones();
  const musica = new Musica(opciones.volumen);
  const funcion = new Funcion(musica, mujer.pose, tela?.viento ?? null, orbita, opciones);
  funcion.modo = enEditor ? 'editor' : 'portada';

  if (params.has('prueba')) Object.assign(window, { prueba: { tela, renderer, raton, control, mujer, musica, funcion, orbita } });

  const contador = new Contador();
  const panel = crearPanel({
    control,
    figura: { leer: () => mujer.figura, poner: ponerFigura },
    contador,
    luz,
    capas: { multitud: multitud.grupo },
    tela: tela && flechas && { viva: tela, flechas },
    personas: multitud.personas,
    calidad,
    funcion,
    musica,
    orbita,
    ver: empezar,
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
  const portada = crearPortada({ musica, funcion, completa: tela !== null, empezar, pausar, editor: abrirEditor });
  musica.alCambiar = () => { portada.pintar(); panel.pintarMusica(); pedir(); };

  function cambiarModo(modo: Funcion['modo']) {
    funcion.modo = modo;
    funcion.pausada = false;
    if (tela) tela.pausada = false;
    control.completa = modo !== 'editor';
    panel.mostrar(modo === 'editor');
  }
  function empezar() {
    if (!musica.lista) return;
    musica.tiempo = 0;
    void musica.tocar();
    if (funcion.modo === 'editor' || !orbita.activa) orbita.reiniciar();
    cambiarModo('funcion');
  }
  function pausar() {
    funcion.pausada = !funcion.pausada;
    if (tela) tela.pausada = funcion.pausada;
    if (funcion.pausada) musica.parar();
    else void musica.tocar();
  }
  function abrirEditor() {
    if (funcion.pausada) pausar();
    orbita.apagar();
    cambiarModo('editor');
  }
  function volverAPortada() {
    musica.parar();
    cambiarModo('portada');
    orbita.reiniciar();
  }
  addEventListener('keydown', (e) => {
    if (funcion.modo === 'editor' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key.toLowerCase() === 'h') abrirEditor();
    if (funcion.modo !== 'funcion') return;
    if (e.key === ' ') { e.preventDefault(); pausar(); }
    if (e.key === 'Escape') volverAPortada();
  });

  function recolocar() {
    const w = innerWidth, h = panel.altoVista();
    renderer.setSize(w, h);
    control.redimensionar(w, h, panel.zonaUtil(w, h));
    panel.colocarMarco(control.marco);
    pedir();
  }
  addEventListener('resize', recolocar);

  function dibujar() {
    luz.ajustarSombras(control.camara.position.length());
    multitud.ajustarDetalle(control.camara.position);
    imagen.dibujar(control.camara);
  }

  const inicial = ENCUADRES_FIJOS.find((e) => e.id === params.get('encuadre')) ?? ENCUADRES_FIJOS.find((e) => e.id === 'vestuario')!;
  if (enEditor) {
    recolocar();
    panel.elegir(inicial, true);
  } else {
    cambiarModo('portada');
    orbita.encender(false);
    if (tela) {
      // Con el telón bajado, la mujer baja los brazos y las telas se posan
      mujer.pose.gesto = 0.6;
      const TOMAS = 120;
      for (let k = 0; k < TOMAS; k++) {
        mujer.pose.gesto = Math.max(0, 0.6 - (k / TOMAS) * 1.1);
        tela.viento.animo = 0;
        mujer.actualizar(0.05);
        tela.calcular(0.05 / tela.ajustesTela.velocidad);
        if (k % 6 === 5) { anunciar('Posando las telas', 0.6 + (k / TOMAS) * 0.3); await fotograma(); }
      }
    }
  }

  function moverSol() {
    tela?.ponerSol(luz.haciaSol);
    luz.haciaSol(mujer.haciaSol);
    if (!multitud.haciaSol.equals(mujer.haciaSol)) {
      multitud.haciaSol.copy(mujer.haciaSol);
      actualizarSombraLejana(renderer, [plaza.volumenes], mujer.haciaSol);
    }
  }
  anunciar('Encendiendo el sol', 0.95);
  await fotograma();
  if (!enEditor) funcion.avanzar(0);
  control.actualizar(0);
  moverSol();
  dibujar();
  portada.lista();
  void musica.preparar();

  let antes = performance.now();
  renderer.setAnimationLoop((ahora: number) => {
    const real = Math.max(0, (ahora - antes) / 1000);
    const dt = Math.min(0.05, real);
    antes = ahora;
    contador.contar(real);
    if (ritmo.medir(real)) { ajustarPixeles(); recolocar(); }
    if (funcion.modo === 'funcion') {
      if (musica.acabada && mujer.pose.gesto < 0.01) volverAPortada();
      if (volver && ahora > volver && !funcion.pausada) { volver = 0; orbita.encender(); }
    }
    funcion.avanzar(dt);
    const activo = control.actualizar(dt);
    moverSol();
    if (tela) mujer.pose.vida.viento.copy(tela.viento.enElCuerpo);
    mujer.actualizar(funcion.pausada || tela?.pausada ? 0 : dt);
    raton?.avanzar(dt);
    tela?.avanzar(dt, real);
    portada.refrescar();
    if (!activo && !sucio && (!tela || tela.pausada)) return;
    sucio = false;
    if (!panel.oculto) panel.refrescar();
    if (flechas) {
      flechas.grupo.visible = flechas.ver && !panel.oculto;
      flechas.actualizar();
    }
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
