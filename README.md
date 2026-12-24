# 26_911_Dune3

Escena web en Three.js y WebGPU: una mujer de blanco con los brazos extendidos
sobre un balcón brutalista, telas movidas por el viento y una multitud en la plaza.

**Estado:** fase 6, escenario y multitud. Quince paños de gasa y una falda de raso se simulan en la GPU y chocan con el cuerpo
y la plataforma. El viento sale del cursor, y se combina con vectores que se editan en la escena y ajustes que se guardan y se exportan en JSON.

## Uso

```sh
npm install
npm run dev            # servidor de desarrollo
npm run build          # web en dist/web
npm run build:archivo  # un único HTML en dist/archivo, se abre con doble clic
```

La simulación necesita WebGPU. Sin él, la maqueta se dibuja con WebGL 2 y las telas quietas. `?webgl` fuerza ese modo,
`?encuadre=trasera` abre en un encuadre concreto y `?densidad=0.3` aligera la multitud.

## Controles

| Acción | Control |
| --- | --- |
| Orbitar / desplazar / acercar | Arrastrar / botón derecho / rueda |
| Volar | W A S D, y Q E para bajar y subir |
| Encuadres predefinidos | 1 a 9 |
| Pausar la tela | Espacio |
| Ocultar el panel | H |

Los encuadres propios se guardan en el navegador y se pueden exportar a JSON.
La focal es equivalente a un sensor de 36 mm de ancho y se refiere al marco.

## Cómo se simula la tela

Dinámica basada en posiciones con paso fijo de 1/900 s. Cada paso tiene cuatro partes:
empuje del viento y gravedad, cuatro rondas de corrección de distancias (cada partícula
reúne las de sus vecinas), límite de distancia a la sujeción y choque con el cuerpo y la plataforma. La tela no choca consigo misma.
El viento suma una dirección general, una corriente ascendente, hasta 8 vectores locales, el soplo del ratón y turbulencia. El panel
muestra los fps y los milisegundos de GPU; "Solo una tira" vuelve a la prueba de la fase 2.
Los patrones están en `src/tela/parches.ts`: costura, dirección de salida, medidas, peso, rigidez y tejido de cada paño.

## Estructura

- `src/escena/medidas.ts`: medidas del escenario en metros, y qué es referencia y qué propuesta
- `src/escena/`: plataforma, fachada, plaza, multitud, mujer, luz y materiales
- `src/escena/multitud.ts`: 208.000 personas en bloques de 80 m con tres niveles de detalle
- `src/escena/sombraLejana.ts`: sombra de las gradas, calculada una vez por posición del sol
- `src/tela/`: simulador, viento, patrones de tela y material de gasa
- `src/escena/figura.bin`: mallas de la mujer, generadas con `herramientas/figura`
- `src/escena/imagen.ts`: desenfoque del fondo, halo, color y grano
- `src/camara/`: cámara libre y encuadres
- `src/ui/`: panel
- `referencias-local/`: imágenes para superponer, fuera de git

## Material de terceros

La anatomía parte de la malla y el esqueleto de [MakeHuman](https://github.com/makehumancommunity/mpfb2), con licencia CC0.
La cara es una mezcla propia. El resto se genera por código.
