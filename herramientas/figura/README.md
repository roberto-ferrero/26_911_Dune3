# Cómo se genera la mujer

`src/escena/figura.bin` sale de estos guiones. Solo hacen falta para cambiar la figura, la pose, el corpiño o el pelo.

La malla, las proporciones y el esqueleto son de MakeHuman, a través de su extensión para Blender, MPFB2.
MakeHuman publica esos datos con licencia CC0. La cara es una mezcla propia de sus parámetros, en `rasgos.py`, y no reproduce a ninguna persona.
El corpiño, el pelo, la piel y las cejas se generan aquí o en `src/escena/mujer.ts`; no hay texturas de terceros.

```sh
pip install bpy numpy scipy
git clone https://github.com/makehumancommunity/mpfb2   # enlazar src/mpfb como extensión de Blender
export MPFB=/ruta/a/mpfb2/src/mpfb
python3 figura.py     # figura.blend y relajada.blend: cuerpo, cara y las dos poses
python3 exportar.py   # malla.npz y puntos.json: huesos, parpadeo y boca
python3 armar.py      # figura.bin.gz: piel recortada, corpiño, mangas, 24.000 hebras de pelo con sus 340 guías, pestañas y cejas
cp figura.bin.gz ../../src/escena/figura.bin
python3 ver.py tfsc   # vistas previas con Cycles, `c` y `d` de cerca; con `relajada` al final, la otra pose
```

El pelo va peinado hacia atrás y cae en bloque (`coleta`, en `armar.py`, da su ancho y su grosor a cada altura).
La simulación de `src/tela/melena.ts` solo mueve las guías, y muy poco; cada hebra viaja con la suya y conserva su sitio en el mechón.
Los movimientos involuntarios (respirar, balancearse, parpadear, mirar) no están en estos archivos: se calculan en `src/escena/vida.ts`.

## El androide

`androide.py` lee lo que dejan `exportar.py` y `armar.py` y escribe `androide.bin.gz`, que va a `src/escena/androide.bin`:

```sh
python3 androide.py
cp androide.bin.gz ../../src/escena/androide.bin
```

La coraza es la propia cabeza de la figura sin orejas, con los ojos cerrados y alisada. Las juntas y el borde se dibujan de perfil, en los píxeles
de la lámina de referencia; `GIRO`, `PIXEL` y `DESDE` ajustan esa lámina al perfil de la cara, y hay que recalcularlos si la cara cambia.
Las placas del cuello y de la columna se levantan sobre la piel y se doblan con ella. Por debajo de la cintura van más finas, para no asomar por el vestido.

Si cambia la pose, hay que pasar los puntos de `puntos.json` a `CUERPO`, en `src/escena/figura.ts`, y revisar `PERFIL` en `src/tela/cuerpo.ts`.
El recorte del vestido, `abierto`, está repetido en `armar.py` y en `mujer.ts`: los dos deben coincidir.
