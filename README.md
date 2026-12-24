# 26_911_Dune3

Escena web en Three.js y WebGPU: una mujer de blanco con los brazos extendidos
sobre un balcón brutalista, telas movidas por el viento y una multitud en la plaza.

**Estado:** fase 1, maqueta del escenario para probar encuadres. Las telas están
quietas; la simulación llega en la fase 2.

## Uso

```sh
npm install
npm run dev            # servidor de desarrollo
npm run build          # web en dist/web
npm run build:archivo  # un único HTML en dist/archivo, se abre con doble clic
```

Sin WebGPU, la maqueta se dibuja con WebGL 2. `?webgl` fuerza ese modo,
`?encuadre=trasera` abre en un encuadre concreto y `?densidad=0.3` aligera la multitud.

## Controles

| Acción | Control |
| --- | --- |
| Orbitar / desplazar / acercar | Arrastrar / botón derecho / rueda |
| Volar | W A S D, y Q E para bajar y subir |
| Encuadres predefinidos | 1 a 8 |
| Ocultar el panel | H |

Los encuadres propios se guardan en el navegador y se pueden exportar a JSON.
La focal es equivalente a un sensor de 36 mm de ancho y se refiere al marco.

## Estructura

- `src/escena/medidas.ts`: medidas del escenario en metros, y qué es referencia y qué propuesta
- `src/escena/`: plataforma, fachada, plaza, multitud, mujer, luz y materiales
- `src/camara/`: cámara libre y encuadres
- `src/ui/`: panel
- `referencias-local/`: imágenes para superponer, fuera de git
