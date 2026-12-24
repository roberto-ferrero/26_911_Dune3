import { AJUSTES_FIJOS, RANGOS, escribirPropios, leerLista, leerPropios, type Ajuste } from '../tela/ajustes';
import type { TelaViva } from '../tela/telaViva';
import { FOCO_INICIAL, MAX_FOCOS, type Foco } from '../tela/viento';
import { descargarJson, pedirArchivo } from './archivos';
import { GENERAL, type Flechas } from './flechas';

export const PLANTILLA_VIENTO = `
  <details open class="viento">
    <summary>Viento</summary>
    <div class="fijos-viento" role="group" aria-label="Ajustes de partida"></div>
    <ol class="lista propios-viento"></ol>
    <div class="guardar">
      <input type="text" name="ajuste" aria-label="Nombre del ajuste" placeholder="Nombre del ajuste" maxlength="60" autocomplete="off">
      <button type="button" data-v="guardar">Guardar</button>
    </div>
    <p class="fila">
      <button type="button" data-v="exportar">Exportar</button>
      <button type="button" data-v="importar">Importar</button>
    </p>
    <p class="estado estado-viento" role="status"></p>
    <div class="mandos mandos-viento"></div>
  </details>
  <details open class="viento">
    <summary>Ratón</summary>
    <p class="nota">El viento sale del cursor y empuja las telas en dirección contraria.</p>
    <div class="mandos mandos-raton"></div>
  </details>
  <details open class="viento">
    <summary>Vectores de viento</summary>
    <p class="nota">En la escena, arrastra la base de una flecha para moverla y la punta para cambiar su dirección y su fuerza.</p>
    <ol class="lista focos"></ol>
    <p class="fila"><button type="button" data-v="foco">Añadir vector</button></p>
    <div class="mandos mandos-foco"></div>
    <label class="si"><input type="checkbox" data-v-si="flechas" checked> Ver las flechas</label>
  </details>
  <details open class="viento">
    <summary>Tela</summary>
    <div class="mandos mandos-tela"></div>
    <p class="fila">
      <button type="button" data-v="pausa" aria-pressed="false">Pausar</button>
      <button type="button" data-v="recolocar">Recolocar tela</button>
    </p>
    <label class="si"><input type="checkbox" data-v-si="una"> Solo una tira</label>
    <p class="medidas" aria-live="off"></p>
  </details>`;

type Mando<T> = [texto: string, clave: keyof T, paso: number, unidad: string];
const coma = (n: number, d: number) => n.toFixed(d).replace('.', ',');

/** Deslizadores ligados a un objeto. Devuelve la función que los repinta. */
function crearMandos<T extends object>(sitio: HTMLElement, datos: () => T, rangos: Record<keyof T, [number, number]>, mandos: Mando<T>[], alCambiar: () => void) {
  const pintores = mandos.map(([texto, clave, paso, unidad]) => {
    const etiqueta = document.createElement('label');
    const valor = document.createElement('output');
    const r = document.createElement('input');
    const [min, max] = rangos[clave];
    Object.assign(r, { type: 'range', min: String(min), max: String(max), step: String(paso) });
    r.dataset.clave = String(clave);
    etiqueta.append(texto, valor, r);
    sitio.append(etiqueta);
    const pintar = () => {
      const n = datos()[clave] as number;
      r.value = String(n);
      valor.textContent = `${coma(n, paso < 0.1 ? 2 : paso < 1 ? 1 : 0)}${unidad}`;
    };
    r.addEventListener('input', () => {
      datos()[clave] = Number(r.value) as T[keyof T];
      pintar();
      alCambiar();
    });
    return pintar;
  });
  return () => pintores.forEach((f) => f());
}

export function crearPanelViento(raiz: HTMLElement, tela: TelaViva, flechas: Flechas, pedir: () => void) {
  const $ = <T extends HTMLElement>(s: string) => raiz.querySelector<T>(s)!;
  const { viento } = tela;
  const estado = $('.estado-viento');
  const campo = $<HTMLInputElement>('[name="ajuste"]');
  let propios = leerPropios();

  const cambiado = () => { tela.guardarAjustes(); marcar(null); pedir(); };
  const pintarViento = crearMandos($('.mandos-viento'), () => viento.ajustes, RANGOS.viento, [
    ['Dirección', 'direccion', 1, '°'],
    ['Inclinación', 'inclinacion', 1, '°'],
    ['Fuerza', 'fuerza', 0.1, ' m/s'],
    ['Corriente ascendente', 'ascendente', 0.1, ' m/s'],
    ['Apertura', 'apertura', 0.05, ''],
    ['Turbulencia', 'turbulencia', 0.01, ''],
    ['Ráfagas', 'rafagas', 0.01, ''],
  ], cambiado);
  const pintarRaton = crearMandos($('.mandos-raton'), () => viento.raton, RANGOS.raton, [
    ['Influencia', 'influencia', 0.01, ''],
    ['Fuerza del soplo', 'fuerza', 0.1, ' m/s'],
  ], cambiado);
  const pintarTela = crearMandos($('.mandos-tela'), () => tela.ajustesTela, RANGOS.tela, [
    ['Peso', 'peso', 1, ' g/m²'],
    ['Rigidez', 'rigidez', 0.01, ''],
    ['Velocidad del tiempo', 'velocidad', 0.05, '×'],
  ], cambiado);
  const zonaFoco = $('.mandos-foco');
  const pintarMandosFoco = crearMandos<Foco>(zonaFoco, () => viento.focos[flechas.elegida] ?? FOCO_INICIAL, RANGOS.foco, [
    ['Dirección', 'direccion', 1, '°'],
    ['Inclinación', 'inclinacion', 1, '°'],
    ['Fuerza', 'fuerza', 0.1, ' m/s'],
    ['Radio', 'radio', 0.05, ' m'],
    ['Borde', 'caida', 0.1, ''],
    ['Ráfagas', 'rafagas', 0.01, ''],
    ['Posición a lo ancho', 'x', 0.01, ' m'],
    ['Altura', 'y', 0.01, ' m'],
    ['Posición hacia la plaza', 'z', 0.01, ' m'],
  ], cambiado);

  function boton(texto: string, alPulsar: () => void, clase = '') {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = texto;
    b.className = clase;
    b.addEventListener('click', alPulsar);
    return b;
  }

  function fila(texto: string, elegir: () => void, borrar: () => void) {
    const li = document.createElement('li');
    const x = boton('×', borrar, 'borrar');
    x.setAttribute('aria-label', `Borrar ${texto}`);
    li.append(boton(texto, elegir), x);
    return li;
  }

  // --- Vectores ---
  let pintados = -1;
  function pintarFocos() {
    const { focos } = viento;
    if (flechas.elegida >= focos.length) flechas.elegida = GENERAL;
    if (pintados !== focos.length) {
      pintados = focos.length;
      $('.focos').replaceChildren(...focos.map((_, i) => fila(`Vector ${i + 1}`, () => {
        flechas.elegida = flechas.elegida === i ? GENERAL : i;
        pintarFocos();
        pedir();
      }, () => {
        focos.splice(i, 1);
        if (flechas.elegida >= i) flechas.elegida--;
        cambiado();
        pintarFocos();
      })));
      $<HTMLButtonElement>('[data-v="foco"]').disabled = focos.length >= MAX_FOCOS;
    }
    $('.focos').querySelectorAll('li > button:first-child').forEach((b, i) => b.setAttribute('aria-current', String(i === flechas.elegida)));
    zonaFoco.hidden = flechas.elegida === GENERAL;
    pintarMandosFoco();
  }

  // --- Ajustes guardados ---
  const texto = (a: Ajuste) => JSON.stringify({ ...a, nombre: '' });
  let marcado = [...AJUSTES_FIJOS, ...propios].find((a) => texto(a) === texto(tela.leerAjustes(''))) ?? null;
  function marcar(a: Ajuste | null) {
    if (a === marcado) return;
    marcado = a;
    pintarAjustes();
  }
  function poner(a: Ajuste) {
    tela.aplicar(a);
    flechas.elegida = GENERAL;
    marcar(a);
    pintar();
    pedir();
  }
  function persistir(mensaje: string) {
    estado.textContent = escribirPropios(propios) ? mensaje : 'El navegador no permite guardar. Usa Exportar para conservar los ajustes.';
    pintarAjustes();
  }
  function pintarAjustes() {
    $('.fijos-viento').replaceChildren(...AJUSTES_FIJOS.map((a) => {
      const b = boton(a.nombre, () => poner(a));
      b.setAttribute('aria-pressed', String(a === marcado));
      return b;
    }));
    $('.propios-viento').replaceChildren(...propios.map((a) => {
      const li = fila(a.nombre, () => poner(a), () => { propios = propios.filter((p) => p !== a); persistir(`«${a.nombre}» borrado.`); });
      li.firstElementChild!.setAttribute('aria-current', String(a === marcado));
      return li;
    }));
  }
  function guardar() {
    const a = tela.leerAjustes(campo.value.trim() || `Ajuste ${propios.length + 1}`);
    propios.push(a);
    campo.value = '';
    campo.blur();
    marcado = a;
    persistir(`«${a.nombre}» guardado en este navegador.`);
  }
  campo.addEventListener('keydown', (e) => { if (e.key === 'Enter') guardar(); });

  function pausar() {
    tela.pausada = !tela.pausada;
    const b = $('[data-v="pausa"]');
    b.setAttribute('aria-pressed', String(tela.pausada));
    b.textContent = tela.pausada ? 'Reanudar' : 'Pausar';
  }

  const acciones: Record<string, () => void> = {
    guardar,
    exportar() {
      // Sin ajustes guardados, exporta el que se está viendo
      void descargarJson(propios.length ? propios : [tela.leerAjustes('Actual')], 'vientos.json', estado);
    },
    importar() {
      pedirArchivo('application/json', async (f) => {
        let nuevos: Ajuste[] = [];
        try { nuevos = leerLista(JSON.parse(await f.text())); } catch { /* se avisa abajo */ }
        if (!nuevos.length) { estado.textContent = 'Ese archivo no contiene ajustes de viento válidos.'; return; }
        propios.push(...nuevos);
        persistir(nuevos.length === 1 ? '1 ajuste importado.' : `${nuevos.length} ajustes importados.`);
      });
    },
    foco() {
      if (viento.focos.length >= MAX_FOCOS) return;
      // Alterna los lados para que las flechas nuevas no se tapen
      const n = viento.focos.length, s = n % 2 ? -1 : 1;
      viento.focos.push({ ...FOCO_INICIAL, x: FOCO_INICIAL.x * s, y: +(FOCO_INICIAL.y + Math.floor(n / 2) * 0.4).toFixed(2), direccion: FOCO_INICIAL.direccion * s });
      flechas.elegida = n;
      cambiado();
      pintarFocos();
    },
    pausa: pausar,
    recolocar: () => tela.sim.reiniciar(),
  };
  raiz.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).dataset.v;
    if (a) acciones[a]?.();
  });
  raiz.addEventListener('change', (e) => {
    const c = e.target as HTMLInputElement;
    if (c.dataset.vSi === 'flechas') flechas.ver = c.checked;
    if (c.dataset.vSi === 'una') tela.montar(!c.checked);
  });

  setInterval(() => {
    const m = tela.leerMedidas();
    const ms = (n: number | null) => (n === null ? 'sin dato' : `${coma(n, 2)} ms`);
    $('.medidas').textContent = tela.pausada
      ? 'Tela en pausa.'
      : `${Math.round(m.fps)} fps, ${m.particulas.toLocaleString('es-ES')} partículas. GPU: tela ${ms(m.tela)}, dibujo ${ms(m.dibujo)}.`;
  }, 500);

  function pintar() {
    pintarViento();
    pintarRaton();
    pintarTela();
    pintarFocos();
  }
  pintarAjustes();
  pintar();

  return {
    pausar,
    /** Tras editar una flecha en la escena. */
    editado() { cambiado(); pintarViento(); pintarFocos(); },
  };
}
