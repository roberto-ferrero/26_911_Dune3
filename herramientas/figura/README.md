# Cómo se genera la mujer

`src/escena/figura.bin` sale de estos guiones. Solo hacen falta para cambiar la figura, la pose, el corpiño o el pelo.

La malla, las proporciones y el esqueleto son de MakeHuman, a través de su extensión para Blender, MPFB2.
MakeHuman publica esos datos con licencia CC0. La cara es una mezcla propia de sus parámetros y no reproduce a ninguna persona.
El corpiño, el pelo, la piel y las cejas se generan aquí o en `src/escena/mujer.ts`; no hay texturas de terceros.

```sh
pip install bpy numpy scipy
git clone https://github.com/makehumancommunity/mpfb2   # enlazar src/mpfb como extensión de Blender
export MPFB=/ruta/a/mpfb2/src/mpfb
python3 figura.py     # figura.blend y relajada.blend: cuerpo, cara y las dos poses
python3 exportar.py   # malla.npz y puntos.json
python3 armar.py      # figura.bin.gz: piel recortada, corpiño, mangas y 10.000 hebras de pelo
cp figura.bin.gz ../../src/escena/figura.bin
python3 ver.py tfs    # vistas previas con Cycles; con `relajada` al final, la otra pose
```

Si cambia la pose, hay que pasar los puntos de `puntos.json` a `CUERPO`, en `src/escena/figura.ts`, y revisar `PERFIL` en `src/tela/cuerpo.ts`.
El recorte del vestido, `abierto`, está repetido en `armar.py` y en `mujer.ts`: los dos deben coincidir.
