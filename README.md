# 26_911_Dune3

Escena web en Three.js y WebGPU: una mujer de blanco con los brazos extendidos
sobre un balcón brutalista, telas movidas por el viento y una multitud en la plaza.

**Estado:** plan completo. Al empezar la música, la mujer alza los brazos y la mirada, y la cámara describe una órbita lenta
a su alrededor. Quince paños de gasa y una falda de raso se simulan en la GPU. El viento combina ajustes y vectores que se
editan en la escena, el soplo del cursor y el espectro de la música.

## Uso

```sh
npm install
npm run dev            # servidor de desarrollo
npm run build          # web en dist/web
npm run build:archivo  # un único HTML en dist/archivo, se abre con doble clic
```

La simulación necesita WebGPU. Sin él, la maqueta se dibuja con WebGL 2 y las telas quietas. `?webgl` fuerza ese modo,
`?editor` abre el editor, `?encuadre=trasera` lo abre en un encuadre concreto, `?calidad=alta|media|baja` elige el nivel,
`?figura=mujer|androide` elige la figura y `?densidad=0.3` aligera la multitud.

## La función

La portada carga la escena y ofrece empezar, elegir la música o abrir el editor. Mientras no se elige una grabación suena un coro
sintético provisional. El archivo de audio se lee en el navegador, no se envía a ningún sitio, y queda recordado para la próxima vez.
También vale dejarlo en `musica-local/`, que está fuera de git.

La apertura de los brazos arranca con el primer sonido del archivo, no con su principio, y dura 14 s. La órbita da una vuelta cada 150 s.
Al acabar la pieza, la mujer baja los brazos. Todo se cambia en la sección Función del editor.

## La figura

La sección Figura del panel cambia entre la mujer y un androide: coraza blanca sin pelo, cuello de silicona, clavículas de metal y placas
que bajan por la columna hasta meterse bajo el vestido.
Las dos comparten cuerpo, gesto y movimientos. El androide lleva el velo cosido a la coraza y no simula el pelo. La elección se recuerda.

## Controles

| Acción | Control |
| --- | --- |
| Orbitar / desplazar / acercar | Arrastrar / botón derecho / rueda |
| Volar | W A S D, y Q E para bajar y subir |
| Encuadres predefinidos | 1 a 9 |
| Pausar | Espacio |
| Cambiar entre la función y el editor | H |
| Cámara en órbita, en el editor | O |
| Mostrar u ocultar el contador de fps | F |
| Volver a la portada | Esc |

Arrastrar durante la función suelta la órbita, que se retoma sola.
Los encuadres propios se guardan en el navegador y se pueden exportar a JSON.
La focal es equivalente a un sensor de 36 mm de ancho y se refiere al marco.

## Cómo se simula la tela

Dinámica basada en posiciones con paso fijo de 1/900 s. Cada paso tiene cuatro partes:
empuje del viento y gravedad, cuatro rondas de corrección de distancias (cada partícula
reúne las de sus vecinas), límite de distancia a la sujeción y choque con el cuerpo y la plataforma. La tela no choca consigo misma.
El viento suma una dirección general, una corriente ascendente, hasta 8 vectores locales, el soplo del ratón y turbulencia. El panel
muestra los fps y los milisegundos de GPU; "Solo una tira" vuelve a la prueba de la fase 2.
Los patrones están en `src/tela/parches.ts`: costura, dirección de salida, medidas, peso, rigidez y tejido de cada paño.

## Cómo suena el viento

Al cargar la música se calcula su espectro entero: ocho bandas entre 80 y 5.000 Hz, treinta veces por segundo, cada una
normalizada con su propio máximo. Cada paño escucha una banda, y la señal recorre la tela desde la costura hasta la punta.
"Música en el viento" decide qué parte del empuje depende de ella: con 0 % el viento es solo el de los ajustes.

## Estructura

- `src/escena/medidas.ts`: medidas del escenario en metros, y qué es referencia y qué propuesta
- `src/escena/`: plataforma, fachada, plaza, multitud, mujer, luz y materiales
- `src/escena/multitud.ts`: 208.000 personas en bloques de 80 m con tres niveles de detalle
- `src/escena/sombraLejana.ts`: sombra de las gradas, calculada una vez por posición del sol
- `src/tela/`: simulador, viento, patrones de tela y material de gasa
- `src/escena/figura.bin`: mallas de la mujer, generadas con `herramientas/figura`
- `src/escena/androide.ts`: cabeza y cuello del androide; las piezas, en `androide.bin`, se cargan al elegirlo
- `src/escena/vida.ts`: respiración, balanceo, mirada, parpadeo y dedos
- `src/tela/melena.ts`: simulación del pelo
- `src/escena/imagen.ts`: desenfoque del fondo, halo, color y grano
- `src/escena/pose.ts`: esqueleto de 16 huesos y paso de la pose relajada a la alzada
- `src/musica/`: reproductor, espectro y coro provisional, que se genera con `herramientas/coro`
- `src/experiencia/`: orden de la función y sus opciones
- `src/calidad.ts`: niveles de calidad y resolución adaptable
- `src/camara/`: cámara libre, órbita y encuadres
- `src/ui/`: portada, panel, contador de fps y tipografía
- `musica-local/`: tu grabación, fuera de git
- `referencias-local/`: imágenes para superponer, fuera de git

## Material de terceros

La anatomía parte de la malla y el esqueleto de [MakeHuman](https://github.com/makehumancommunity/mpfb2), con licencia CC0.
La cara es una mezcla propia. El resto se genera por código.
El título usa la tipografía [Marcellus](https://fonts.google.com/specimen/Marcellus), con licencia SIL OFL 1.1.
La grabación de *Spem in alium* no se incluye: publicarla en la web exige permiso de quien tenga sus derechos.
