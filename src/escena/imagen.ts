import * as THREE from 'three/webgpu';
import { Fn, dot, float, mix, pass, renderOutput, screenUV, smoothstep, vec3, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { film } from 'three/addons/tsl/display/FilmNode.js';

/** Acabado de cámara: halo en los blancos, etalonaje cálido y un poco de grano. */
export function crearImagen(renderer: THREE.WebGPURenderer, escena: THREE.Scene) {
  const proceso = new THREE.RenderPipeline(renderer);
  let camara: THREE.Camera | null = null;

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
    dibujar(c: THREE.Camera) {
      if (c !== camara) montar(c);
      proceso.render();
    },
  };
}
