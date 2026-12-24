import * as THREE from 'three/webgpu';
import { Fn, Loop, cos, dot, float, int, interleavedGradientNoise, mix, pass, renderOutput, screenCoordinate, screenSize, screenUV, sin, smoothstep, sqrt, texture, uniform, vec2, vec3, vec4, positionGeometry } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { CERCA, FONDO } from './capas';
import { film } from 'three/addons/tsl/display/FilmNode.js';

/** Diámetro de la abertura en metros: unos 68 mm a f/4, como en la imagen trasera. */
const ABERTURA = 0.016;
const FOCO = new THREE.Vector3(0, 1.2, 0);
const MUESTRAS = 22;

/** Acabado de cámara: halo en los blancos, etalonaje cálido y un poco de grano. */
export function crearImagen(renderer: THREE.WebGPURenderer, escena: THREE.Scene) {
  const proceso = new THREE.RenderPipeline(renderer);
  let camara: THREE.Camera | null = null;

  // Fondo desenfocado: la plaza se dibuja aparte y vuelve como telón detrás de la
  // mujer. Así la gasa, que no tiene profundidad, no se emborrona con lo que hay detrás.
  const fondo = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const radio = uniform(0);
  const telon = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false, fog: false }));
  telon.material.vertexNode = vec4(positionGeometry.xy, 0, 1);
  telon.material.colorNode = Fn(() => {
    const giro = interleavedGradientNoise(screenCoordinate.xy).mul(6.283).toVar();
    const suma = vec3(0).toVar();
    Loop(MUESTRAS, ({ i }) => {
      const k = float(int(i));
      const a = k.mul(2.39996).add(giro);
      const d = sqrt(k.add(0.5).div(MUESTRAS)).mul(radio);
      suma.addAssign(texture(fondo.texture, screenUV.add(vec2(cos(a), sin(a)).mul(d).div(screenSize))).rgb.min(6));
    });
    return suma.div(MUESTRAS);
  })();
  telon.frustumCulled = false;
  telon.renderOrder = -100;
  telon.visible = false;
  escena.add(telon);
  const camaraFondo = new THREE.PerspectiveCamera();
  const tamano = new THREE.Vector2();

  function prepararFondo(c: THREE.PerspectiveCamera) {
    renderer.getDrawingBufferSize(tamano);
    const s = c.position.distanceTo(FOCO);
    const focalPx = tamano.y / 2 / Math.tan(THREE.MathUtils.degToRad(c.fov) / 2);
    radio.value = Math.min(24, (ABERTURA * focalPx) / s / 2);
    // Lejos del balcón el telón taparía lo que hay delante de la gente, y ya no hay desenfoque que ver
    const activo = s < 45 && radio.value > 0.5;
    telon.visible = activo;
    c.layers.set(CERCA);
    if (!activo) { c.layers.enable(FONDO); return; }
    if (fondo.width !== tamano.x || fondo.height !== tamano.y) fondo.setSize(tamano.x, tamano.y);
    camaraFondo.copy(c);
    camaraFondo.layers.set(FONDO);
    const antes = renderer.getRenderTarget();
    renderer.setRenderTarget(fondo);
    renderer.render(escena, camaraFondo);
    renderer.setRenderTarget(antes);
  }

  function montar(c: THREE.Camera) {
    camara = c;
    const vista = pass(escena, c, { samples: 4 });
    const color = vista.getTextureNode();
    const halo = bloom(color, 0.1, 0.45, 1.35);
    const salida = renderOutput(color.add(halo));
    const etalonada = Fn(() => {
      const c = salida.rgb.toVar();
      const brillo = dot(c, vec3(0.2126, 0.7152, 0.0722)).toVar();
      c.assign(mix(vec3(brillo), c, 1.12)); // algo más de color del que deja AgX
      c.assign(mix(c, c.mul(c).mul(c.mul(-2).add(3)), 0.5)); // contraste en S
      c.mulAssign(mix(vec3(0.985, 0.985, 1.015), vec3(1.02, 1.0, 0.955), smoothstep(0.1, 0.75, brillo))); // sombras neutras, luces cálidas
      const r = screenUV.sub(0.5).length();
      c.mulAssign(float(1).sub(smoothstep(0.45, 0.95, r).mul(0.25)));
      return vec4(c, 1);
    })();
    proceso.outputColorTransform = false;
    proceso.outputNode = film(etalonada, float(0.03));
    proceso.needsUpdate = true;
  }

  return {
    dibujar(c: THREE.PerspectiveCamera) {
      prepararFondo(c);
      if (c !== camara) montar(c);
      proceso.render();
    },
  };
}
