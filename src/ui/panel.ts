import type * as THREE from 'three/webgpu';
import type { ControlCamara, Marco } from '../camara/controlCamara';
import { ENCUADRES_FIJOS, FORMATOS, escribirGuardados, leerGuardados, validar, type Encuadre } from '../camara/encuadres';
import { SOL_INICIAL, type Sol } from '../escena/luz';
import type { TelaViva } from '../tela/telaViva';
import { descargar, descargarJson, pedirArchivo } from './archivos';
import type { Flechas } from './flechas';
import { FIGURAS, recordarFigura, type IdFigura } from '../escena/mujer';
import type { Contador } from './contador';
import { CALIDADES, recordarCalidad, type Calidad } from '../calidad';
import type { Orbita } from '../camara/orbita';
import type { Funcion } from '../experiencia/funcion';
import type { Musica } from '../musica/musica';
import { PLANTILLA_FUNCION, crearPanelFuncion } from './panelFuncion';
import { PLANTILLA_VIENTO, crearPanelViento } from './panelViento';

interface Opciones {
  control: ControlCamara;
  figura: { leer(): IdFigura; poner(id: IdFigura): Promise<void> };
  contador: Contador;
  luz: { fijar(s: Sol): void };
  capas: { multitud: THREE.Object3D };
  tela: { viva: TelaViva; flechas: Flechas } | null;
  personas: number;
  calidad: Calidad;
  funcion: Funcion;
  musica: Musica;
  orbita: Orbita;
  /** Empieza la función desde el principio. */
  ver(): void;
  pedir(): void;
  recolocar(): void;
  capturar(): HTMLCanvasElement;
}

// Imágenes locales opcionales; la carpeta no se sube al repositorio.
const locales = import.meta.glob<string>('../../referencias-local/*.jpg', { eager: true, query: '?inline', import: 'default' });
const imagenes: Record<string, string> = {};
for (const [ruta, url] of Object.entries(locales)) imagenes[ruta.split('/').pop()!.replace('.jpg', '')] = url;

const PLANTILLA = `
<div class="marco" aria-hidden="true"><img alt="" hidden><i class="tercios"></i></div>
<aside class="panel">
  <h1>El balcón</h1>
  <details open>
    <summary>Figura</summary>
    <div class="formatos figuras" role="group" aria-label="Figura"></div>
    <p class="estado estado-figura" role="status"></p>
  </details>
  ${PLANTILLA_FUNCION}
  <details>
    <summary>Encuadres</summary>
    <ol class="lista fijos"></ol>
    <ol class="lista propios"></ol>
    <div class="guardar">
      <input name="nombre" aria-label="Nombre del encuadre" placeholder="Nombre del encuadre" maxlength="60" autocomplete="off">
      <button type="button" data-a="guardar">Guardar</button>
    </div>
    <p class="fila">
      <button type="button" data-a="exportar">Exportar</button>
      <button type="button" data-a="importar">Importar</button>
      <button type="button" data-a="captura">Captura PNG</button>
    </p>
    <p class="estado" role="status"></p>
  </details>
  ${PLANTILLA_VIENTO}
  <details open>
    <summary>Cámara</summary>
    <label>Focal <output data-o="focal"></output><input type="range" data-r="focal" min="2.64" max="5.7" step="0.005"></label>
    <label>Giro <output data-o="giro"></output><input type="range" data-r="giro" min="-15" max="15" step="0.25"></label>
    <div class="formatos encuadrar" role="group" aria-label="Formato"></div>
    <label class="si"><input type="checkbox" data-c="tercios"> Guía de tercios</label>
  </details>
  <details>
    <summary>Referencia</summary>
    <label>Opacidad <output data-o="opacidad"></output><input type="range" data-r="opacidad" min="0" max="1" step="0.01" value="0"></label>
    <p class="fila"><button type="button" data-a="imagen">Cargar imagen</button></p>
  </details>
  <details>
    <summary>Escena</summary>
    <label>Dirección del sol <output data-o="azimut"></output><input type="range" data-r="azimut" min="-180" max="180" step="1"></label>
    <label>Altura del sol <output data-o="elevacion"></output><input type="range" data-r="elevacion" min="5" max="88" step="1"></label>
    <label class="si"><input type="checkbox" data-c="multitud" checked> Multitud</label>
    <label class="si"><input type="checkbox" data-c="contador"> Contador de fps (tecla F)</label>
    <p class="nota calidad-nota">Calidad. Al cambiarla, la página se recarga.</p>
    <div class="formatos calidades" role="group" aria-label="Calidad"></div>
  </details>
  <footer>
    <p>Arrastrar: orbitar. Botón derecho: desplazar. Rueda: acercar. W A S D, Q E: volar. 1 a 9: encuadres. Espacio: pausar la tela. O: cámara en órbita. F: contador de fps. H: ocultar panel.</p>
    <p class="datos"></p>
  </footer>
</aside>`;

const ANCHO_PANEL = 280;

export function crearPanel(o: Opciones) {
  const raiz = document.createElement('div');
  raiz.innerHTML = PLANTILLA;
  document.body.append(raiz);
  const $ = <T extends HTMLElement>(s: string) => raiz.querySelector<T>(s)!;
  const { control } = o;

  const marco = $('.marco');
  const img = $<HTMLImageElement>('.marco img');
  const estado = $('.estado:not(.estado-figura)');
  const rango = (n: string) => $<HTMLInputElement>(`[data-r="${n}"]`);
  const salida = (n: string, t: string) => { $(`[data-o="${n}"]`).textContent = t; };

  let propios = leerGuardados();
  let elegido: string | null = null;
  let oculto = false;
  let imagenPropia: string | null = null;
  const sol = { ...SOL_INICIAL };

  $('.datos').textContent =
    `${o.tela ? 'WebGPU' : 'WebGL 2 (este navegador no ofrece WebGPU)'}, ${o.personas.toLocaleString('es-ES')} personas`;

  // --- Encuadres ---
  function pintarListas() {
    const fila = (e: Encuadre, i: number) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.id = e.id;
      const nombre = document.createElement('span');
      nombre.textContent = e.nombre;
      b.append(nombre);
      const nota = document.createElement('small');
      nota.textContent = i < ENCUADRES_FIJOS.length && e.fijo ? `${i + 1}` : `${Math.round(e.focal)} mm`;
      b.append(nota);
      b.addEventListener('click', () => elegir(e));
      li.append(b);
      if (!e.fijo) {
        const x = document.createElement('button');
        x.type = 'button';
        x.className = 'borrar';
        x.textContent = '×';
        x.setAttribute('aria-label', `Borrar ${e.nombre}`);
        x.addEventListener('click', () => { propios = propios.filter((p) => p !== e); persistir(`«${e.nombre}» borrado.`); });
        li.append(x);
      }
      return li;
    };
    $('.fijos').replaceChildren(...ENCUADRES_FIJOS.map(fila));
    $('.propios').replaceChildren(...propios.map(fila));
    marcar(elegido);
  }

  function persistir(mensaje: string) {
    const ok = escribirGuardados(propios);
    estado.textContent = ok ? mensaje : 'El navegador no permite guardar. Usa Exportar para conservar los encuadres.';
    pintarListas();
  }

  function marcar(id: string | null) {
    elegido = id;
    raiz.querySelectorAll<HTMLElement>('[data-id]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.id === id)));
  }

  function elegir(e: Encuadre, inmediato = false) {
    o.orbita.apagar();
    if (control.formato !== e.formato) {
      control.formato = e.formato;
      o.recolocar();
    }
    pintarFormatos();
    ponerImagen(e.referencia);
    control.ir(e, inmediato);
    marcar(e.id);
  }

  function ponerImagen(referencia?: string) {
    const url = imagenPropia ?? (referencia ? imagenes[referencia] : undefined);
    if (url) img.src = url;
    img.hidden = !url;
    rango('opacidad').disabled = !url;
  }

  // Sin <form>: los marcos aislados pueden bloquear el envío de formularios.
  const campo = $<HTMLInputElement>('[name="nombre"]');
  campo.addEventListener('keydown', (e) => { if (e.key === 'Enter') guardar(); });
  function guardar() {
    const e = control.actual(campo.value.trim() || `Encuadre ${propios.length + 1}`);
    propios.push(e);
    campo.value = '';
    campo.blur();
    elegido = e.id;
    persistir(`«${e.nombre}» guardado en este navegador.`);
  }

  const acciones: Record<string, () => void> = {
    guardar,
    exportar() {
      if (!propios.length) { estado.textContent = 'Todavía no hay encuadres guardados.'; return; }
      void descargarJson(propios, 'encuadres.json', estado);
    },
    importar() {
      pedirArchivo('application/json', async (f) => {
        let nuevos: Encuadre[] = [];
        try { nuevos = validar(JSON.parse(await f.text())); } catch { /* se avisa abajo */ }
        if (!nuevos.length) { estado.textContent = 'Ese archivo no contiene encuadres válidos.'; return; }
        propios.push(...nuevos);
        persistir(nuevos.length === 1 ? '1 encuadre importado.' : `${nuevos.length} encuadres importados.`);
      });
    },
    captura() {
      o.capturar().toBlob((b) => { if (b) void descargar(b, 'encuadre.png', estado); }, 'image/png');
    },
    imagen() {
      pedirArchivo('image/*', (f) => {
        if (imagenPropia) URL.revokeObjectURL(imagenPropia);
        imagenPropia = URL.createObjectURL(f);
        ponerImagen();
        if (Number(rango('opacidad').value) === 0) rango('opacidad').value = '0.5';
        opacidad();
      });
    },
  };
  raiz.addEventListener('click', (ev) => {
    const a = (ev.target as HTMLElement).dataset.a;
    if (a) acciones[a]?.();
  });

  // --- Cámara ---
  function pintarFormatos() {
    $('.encuadrar').replaceChildren(...Object.keys(FORMATOS).map((f) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = f;
      b.setAttribute('aria-pressed', String(f === control.formato));
      b.addEventListener('click', () => { control.formato = f; pintarFormatos(); o.recolocar(); });
      return b;
    }));
  }
  rango('focal').addEventListener('input', (e) => {
    control.focal = Math.exp(Number((e.target as HTMLInputElement).value));
    marcar(null);
    control.aplicarOptica();
  });
  rango('giro').addEventListener('input', (e) => {
    control.giro = Number((e.target as HTMLInputElement).value);
    marcar(null);
    o.pedir();
  });

  // --- Tela y viento ---
  const viento = o.tela && crearPanelViento(raiz, o.tela.viva, o.tela.flechas, o.pedir);
  if (!viento) {
    const aviso = document.createElement('p');
    aviso.textContent = 'La simulación de tela necesita WebGPU. Ábrela en una versión reciente de Chrome o Edge.';
    const [primera, ...resto] = raiz.querySelectorAll('.viento');
    primera.replaceChildren(primera.querySelector('summary')!, aviso);
    resto.forEach((s) => s.remove());
  }

  // --- Referencia y escena ---
  function opacidad() {
    const v = Number(rango('opacidad').value);
    img.style.opacity = String(v);
    salida('opacidad', `${Math.round(v * 100)} %`);
  }
  rango('opacidad').addEventListener('input', opacidad);

  function pintarSol() {
    rango('azimut').value = String(sol.azimut);
    rango('elevacion').value = String(sol.elevacion);
    salida('azimut', `${sol.azimut}°`);
    salida('elevacion', `${sol.elevacion}°`);
  }
  for (const clave of ['azimut', 'elevacion'] as const) {
    rango(clave).addEventListener('input', (e) => {
      sol[clave] = Number((e.target as HTMLInputElement).value);
      pintarSol();
      o.luz.fijar(sol);
      o.pedir();
    });
  }
  raiz.addEventListener('change', (ev) => {
    const c = ev.target as HTMLInputElement;
    if (c.dataset.c === 'tercios') marco.classList.toggle('con-tercios', c.checked);
    if (c.dataset.c === 'multitud') o.capas.multitud.visible = c.checked;
    if (c.dataset.c === 'contador') o.contador.visible = c.checked;
    o.pedir();
  });
  o.contador.alCambiar = () => { $<HTMLInputElement>('[data-c="contador"]').checked = o.contador.visible; };
  o.contador.alCambiar();

  addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
    if (e.ctrlKey || e.metaKey || e.altKey || o.funcion.modo !== 'editor') return;
    if (e.key.toLowerCase() === 'h') mostrar(oculto);
    if (e.key.toLowerCase() === 'o') { if (o.orbita.activa) o.orbita.apagar(); else o.orbita.encender(); }
    if (e.key === ' ' && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      viento?.pausar();
      return;
    }
    const n = Number(e.key);
    if (n >= 1 && n <= ENCUADRES_FIJOS.length) elegir(ENCUADRES_FIJOS[n - 1]);
  });

  function mostrar(si: boolean) {
    oculto = !si;
    raiz.classList.toggle('sin-panel', oculto);
    o.recolocar();
  }

  const panelFuncion = crearPanelFuncion(raiz, o.funcion, o.musica, o.orbita, o.ver);
  $('.calidades').replaceChildren(...CALIDADES.map((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = c.nombre;
    b.setAttribute('aria-pressed', String(c === o.calidad));
    b.addEventListener('click', () => { if (c !== o.calidad) { recordarCalidad(c.id); location.reload(); } });
    return b;
  }));

  function pintarFiguras() {
    $('.figuras').replaceChildren(...FIGURAS.map(({ id, nombre }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = nombre;
      b.setAttribute('aria-pressed', String(id === o.figura.leer()));
      b.addEventListener('click', () => {
        const aviso = $('.estado-figura');
        aviso.textContent = '';
        recordarFigura(id);
        o.figura.poner(id).then(o.pedir, (e: unknown) => { console.error(e); aviso.textContent = 'No se ha podido cargar esa figura.'; pintarFiguras(); });
        pintarFiguras();
        $<HTMLButtonElement>(`.figuras [aria-pressed="true"]`).focus();
      });
      return b;
    }));
  }

  pintarListas();
  pintarFormatos();
  pintarFiguras();
  pintarSol();
  opacidad();

  return {
    elegir,
    mostrar,
    pintarMusica: panelFuncion.pintar,
    vientoEditado: () => viento?.editado(),
    get oculto() { return oculto; },
    marcar,
    /** En pantallas estrechas el panel ocupa la mitad inferior y la vista, la superior. */
    altoVista: () => (innerWidth < 720 && !oculto ? Math.floor(innerHeight / 2) : innerHeight),
    zonaUtil(w: number, h: number): Marco {
      const panel = oculto || w < 720 ? 0 : ANCHO_PANEL;
      const m = oculto ? 0 : 16;
      return { x: panel + m, y: m, ancho: w - panel - m * 2, alto: h - m * 2 };
    },
    colocarMarco(m: Marco) {
      Object.assign(marco.style, { left: `${m.x}px`, top: `${m.y}px`, width: `${m.ancho}px`, height: `${m.alto}px` });
    },
    refrescar() {
      panelFuncion.refrescar();
      rango('focal').value = String(Math.log(control.focal));
      rango('giro').value = String(control.giro);
      salida('focal', `${Math.round(control.focal)} mm`);
      salida('giro', `${control.giro.toFixed(1).replace('.', ',')}°`);
    },
  };
}
