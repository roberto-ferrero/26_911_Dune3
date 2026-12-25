"""Cabeza y cuello del androide: una coraza blanca sobre la misma figura.

Lee malla.npz y piel.npy, que deja armar.py, y escribe androide.bin.gz. Las juntas y los bordes de la
coraza se dibujan de perfil, en los píxeles de la lámina de referencia, y `lamina` lleva cada punto
de la cabeza a esos píxeles. Las piezas del cuello se dibujan sobre la piel, en metros.
"""
import gzip, json
import bpy  # noqa: F401  trae mathutils
import numpy as np
import scipy.sparse as sp
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree

Z = np.load('malla.npz', allow_pickle=True)
p, q, tri = Z['p'].astype(float), Z['q'].astype(float), Z['tri']
W = Z['W'].astype(float)
J = {k: np.array(v) for k, v in json.loads(str(Z['J'])).items()}
E = json.loads(str(Z['E']))
orejas, boca_dentro = Z['ears'], Z['inside_mouth']
MM = .001

# ---------------------------------------------------------------- herramientas de malla

def unir(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)

def normales(v, t):
    f = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])
    n = np.zeros_like(v)
    for k in range(3): np.add.at(n, t[:, k], f)
    return unir(n)

def recortar(t, vale, *datos):
    """Deja los triángulos con los tres vértices en `vale` y solo los vértices que usan."""
    t = t[vale[t].all(1)]
    u = np.unique(t)
    nuevo = np.full(len(vale), -1)
    nuevo[u] = np.arange(len(u))
    return (nuevo[t], *(d[u] for d in datos))

def partir(A, t, campo, valor):
    """Corta la malla por la línea donde `campo` vale `valor`. A lleva todos los datos de cada vértice, primero su posición."""
    c = campo(A[:, :3]) - valor
    c[np.abs(c) < 1e-7] = 1e-7
    s = c[t] > 0
    k = s.sum(1)
    entero = (k == 0) | (k == 3)
    r = t[~entero]
    sr = s[~entero]
    solo = np.where(sr.sum(1) == 1, sr.argmax(1), (~sr).argmax(1))  # el vértice que queda a un lado
    i = np.arange(len(r))
    a, b, d = r[i, solo], r[i, (solo + 1) % 3], r[i, (solo + 2) % 3]
    lados = np.sort(np.concatenate([np.stack([a, b], 1), np.stack([a, d], 1)]), 1)
    unicos, donde = np.unique(lados, axis=0, return_inverse=True)
    donde = donde.reshape(-1)
    x = (c[unicos[:, 0]] / (c[unicos[:, 0]] - c[unicos[:, 1]]))[:, None]
    A2 = np.concatenate([A, A[unicos[:, 0]] * (1 - x) + A[unicos[:, 1]] * x])
    ab, ad = donde[:len(r)] + len(A), donde[len(r):] + len(A)
    return A2, np.concatenate([t[entero], np.stack([a, ab, ad], 1), np.stack([ab, b, d], 1), np.stack([ab, d, ad], 1)])

def quedarse(A, t, campo, valor=0.):
    """Corta por el borde y tira lo de fuera."""
    A, t = partir(A, t, campo, valor)
    c = campo(A[t].mean(1)[:, :3])
    return recortar(t[c > valor], np.ones(len(A), bool), A)[::-1]

def contorno(t):
    """Aristas del borde, con el sentido de su triángulo."""
    l = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    _, d, n = np.unique(np.sort(l, 1), axis=0, return_inverse=True, return_counts=True)
    return l[n[d.reshape(-1)] == 1]

def subdividir(A, t):
    l = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1)
    u, d = np.unique(l, axis=0, return_inverse=True)
    d = d.reshape(-1) + len(A)
    ab, bc, ca = d[:len(t)], d[len(t):2 * len(t)], d[2 * len(t):]
    return np.concatenate([A, (A[u[:, 0]] + A[u[:, 1]]) / 2]), np.concatenate([np.stack(x, 1) for x in ((t[:, 0], ab, ca), (ab, t[:, 1], bc), (ca, bc, t[:, 2]), (ab, bc, ca))])

# ---------------------------------------------------------------- dibujo en dos dimensiones

def redondear(P, r, cerrada=True):
    """Lima las esquinas de una línea con curvas que empiezan a `r` de cada una."""
    P = np.array([b for a, b in zip([None, *P], P) if a != b], float)
    n, sale = len(P), []
    for i, c in enumerate(P):
        if not cerrada and i in (0, n - 1):
            sale.append(c)
            continue
        a, b = P[i - 1] - c, P[(i + 1) % n] - c
        la, lb = np.linalg.norm(a), np.linalg.norm(b)
        a, b = c + a * min(r / la, .48), c + b * min(r / lb, .48)
        sale += [a * (1 - x) ** 2 + 2 * c * x * (1 - x) + b * x * x for x in np.linspace(0, 1, 7)]
    return np.array(sale)

def a_linea(x, P, cerrada=False):
    """Distancia de cada punto a una línea quebrada."""
    A, B = (P, np.roll(P, -1, 0)) if cerrada else (P[:-1], P[1:])
    m = np.full(len(x), 1e9)
    for a, b in zip(A, B):
        e = b - a
        h = np.clip(((x - a) @ e) / max(e @ e, 1e-12), 0, 1)
        m = np.minimum(m, np.linalg.norm(x - a - h[:, None] * e, axis=1))
    return m

def con_lado(x, P):
    """Como `a_linea`, pero negativa a la derecha de la línea: sirve para cortar justo por ella."""
    m, s = np.full(len(x), 1e9), np.ones(len(x))
    for a, b in zip(P[:-1], P[1:]):
        e = b - a
        h = np.clip(((x - a) @ e) / max(e @ e, 1e-12), 0, 1)
        d = np.linalg.norm(x - a - h[:, None] * e, axis=1)
        c = e[0] * (x[:, 1] - a[1]) - e[1] * (x[:, 0] - a[0])
        s, m = np.where(d < m, np.where(c < 0, -1, 1), s), np.minimum(d, m)
    return m * s

def poligono(x, P):
    """Distancia al borde, positiva dentro."""
    dentro = np.zeros(len(x), bool)
    for a, b in zip(P, np.roll(P, -1, 0)):
        cruza = (a[1] > x[:, 1]) != (b[1] > x[:, 1])
        dentro ^= cruza & (x[:, 0] < (b[0] - a[0]) * (x[:, 1] - a[1]) / (b[1] - a[1] if b[1] != a[1] else 1e-12) + a[0])
    return a_linea(x, P, True) * np.where(dentro, 1, -1)

# ---------------------------------------------------------------- de la cabeza a la lámina

# Encajan el perfil de la lámina en el de la figura
GIRO, PIXEL, DESDE = np.radians(-23.6016), .355213 * MM, np.array([.384258, 2.014117])
R = np.array([[np.cos(GIRO), -np.sin(GIRO)], [np.sin(GIRO), np.cos(GIRO)]])
ARRIBA = np.array([0, *([0, 1.] @ R)[::-1]])  # la vertical de la lámina, en los ejes de la escena

def lamina(v):
    """De la escena (x, y, z) a los píxeles de la vista de perfil."""
    return -((v[:, [2, 1]] - DESDE) @ R.T) / PIXEL

def escena(x, y):
    """Al revés: (z, y) de un píxel de la vista de perfil."""
    return (np.array([-x, -y]) @ R) * PIXEL + DESDE

# Borde de la coraza: barbilla, mandíbula, disco, lóbulo tras la oreja y nuca
BORDE = redondear([(1000, 100), (1000, 903), (1392, 903), (1455, 868), (1520, 847), (1582, 824), (1600, 786), (1614, 690), (1694, 682), (1752, 744), (1802, 696), (1850, 688), (2100, 688), (2100, 100)], 30)
CORONA = redondear([(1641, 200), (1643, 286), (1652, 370), (1653, 450), (1650, 560)], 40, False)
SIEN = redondear([(1653, 376), (1590, 379), (1520, 415), (1472, 482), (1472, 502), (1525, 580), (1610, 592)], 40, False)
MEJILLA = redondear([(1600, 626), (1540, 640), (1470, 676), (1436, 740), (1428, 852), (1446, 866), (1470, 900)], 45, False)
NUCA = redondear([(1700, 624), (1755, 618), (1795, 600), (1830, 574), (1862, 548), (1900, 530)], 40, False)
JUNTAS = [CORONA, SIEN, MEJILLA, NUCA]
RANURA = ((1441, 846), (1456, 841))
HUECOS = ((-.58, .47), (-.47, .60)), ((.46, -.62), (.58, -.48))
BOCA = .1
# Desde el centro de la cara y el ojo: x, y, ancho, alto y relieve
RETOQUES = [(17, 9, 9, 7, -2.6), (32, 11, 13, 5, -1.4), (30, 0, 13, 9, .5)]
DISCO, RADIO = np.array([1648., 620.]), 27.7 * MM

def borde(v):
    # La mandíbula, vista desde un poco más abajo: así el borde queda por dentro de su arista
    x = lamina(v)
    media = np.interp(x[:, 0], [1425, 1470, 1520, 1600, 1640], [0, 34, 44, 52, 52]) * MM
    baja = np.clip((x[:, 1] - 760) / 60, 0, 1) * np.clip((1640 - x[:, 0]) / 30, 0, 1)
    x[:, 1] += .75 * baja * np.maximum(media - abs(v[:, 0]), 0) / PIXEL
    return poligono(x, BORDE) * PIXEL
def juntas(v):
    x = lamina(v)
    return np.min([a_linea(x, J_) for J_ in JUNTAS], 0) * PIXEL
def ranura(v): return a_linea(lamina(v), np.array(RANURA, float)) * PIXEL

# ---------------------------------------------------------------- superficie de la cabeza

def icosfera(n):
    """Esfera de triángulos casi iguales: cada cara del icosaedro, dividida en n²."""
    f = (1 + 5 ** .5) / 2
    v = np.array([(-1, f, 0), (1, f, 0), (-1, -f, 0), (1, -f, 0), (0, -1, f), (0, 1, f), (0, -1, -f), (0, 1, -f), (f, 0, -1), (f, 0, 1), (-f, 0, -1), (-f, 0, 1)])
    c = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    P, T = [], []
    for a, b, d in c:
        base = sum(map(len, P))
        ij = [(i, j) for i in range(n + 1) for j in range(n + 1 - i)]
        num = {x: base + k for k, x in enumerate(ij)}
        P.append(np.array([v[a] * (n - i - j) + v[b] * i + v[d] * j for i, j in ij]) / n)
        T += [(num[i, j], num[i + 1, j], num[i, j + 1]) for i in range(n) for j in range(n - i)]
        T += [(num[i + 1, j], num[i + 1, j + 1], num[i, j + 1]) for i in range(n - 1) for j in range(n - 1 - i)]
    P = unir(np.concatenate(P))
    _, uno, d = np.unique(P.round(6), axis=0, return_index=True, return_inverse=True)
    return P[uno], d.reshape(-1)[np.array(T)]

def vecinos(n, t):
    l = np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]])
    A = sp.csr_matrix((np.ones(len(l) * 2), (np.r_[l[:, 0], l[:, 1]], np.r_[l[:, 1], l[:, 0]])), (n, n))
    A.data[:] = 1
    return sp.diags(1 / np.asarray(A.sum(1)).ravel()) @ A

def rampa(a, b, x):
    x = np.clip((x - a) / (b - a), 0, 1)
    return x * x * (3 - 2 * x)

DELANTE = np.cross([1., 0, 0], ARRIBA)
def cabeza():
    """La cabeza de la figura, vista desde su centro: sin orejas, con los ojos cerrados y sin pliegues."""
    cara = p + Z['parpado'] - BOCA * Z['boca']
    vale = (p[:, 1] > 1.47) & (abs(p[:, 0]) < .12) & (orejas < .1) & (boca_dentro < .3)
    centro = np.array([0, *escena(1590, 585)[::-1]])
    d, t = icosfera(66)
    # Los puntos se juntan hacia la cara, donde está el detalle
    foco = unir(DELANTE - .35 * ARRIBA)
    c = d @ foco
    giro = 2 * np.arctan(np.tan(np.arccos(np.clip(c, -1, 1)) / 2) / 1.75)
    d = unir(d - c[:, None] * foco) * np.sin(giro)[:, None] + foco * np.cos(giro)[:, None]
    arbol = BVHTree.FromPolygons(cara.tolist(), tri[vale[tri].all(1)].tolist())
    r = np.full(len(d), np.nan)
    for i, x in enumerate(d):
        h = arbol.ray_cast(Vector(centro + x * .17), Vector(-x), .17)[3]
        if h is not None: r[i] = .17 - h
    # Bajo las orejas y en el cuello no hay cabeza: la superficie continúa con la curva de alrededor
    r[r < .045] = np.nan
    V = vecinos(len(d), t).tocsr()
    L = sp.identity(len(d)) - V
    curva = (L.T @ L).tocsr()
    def rellenar(r, falta):
        r = r.copy()
        r[falta] = spsolve(curva[falta][:, falta].tocsc(), -(curva[falta][:, ~falta] @ r[~falta]))
        return r
    r = rellenar(r, np.isnan(r))
    v = centro + d * r[:, None]
    x, a = lamina(v), abs(v[:, 0])
    def desde(punto, ancho, alto):
        """Distancia a un punto de la cara y a su simétrico, en radios de una elipse."""
        e = v - punto
        return np.hypot((a - abs(punto[0])) / ancho, (e @ ARRIBA) / alto) + 9 * (x[:, 0] > 1500)
    ojo = J['eye.L']
    # La línea de los párpados desaparece y queda el bulto del ojo
    r = rellenar(r, desde(ojo - .006 * ARRIBA, .0215, .0115) < 1)
    # Los orificios de la nariz se cierran casi del todo
    alto = r
    for _ in range(6): alto = np.maximum.reduceat(alto[V.indices], V.indptr[:-1])
    for _ in range(6): alto = np.minimum.reduceat(alto[V.indices], V.indptr[:-1])
    r = np.where((x[:, 0] < 1375) & (abs(x[:, 1] - 715) < 32) & (a < .017), r + .75 * np.maximum(alto - r, 0), r)
    # Alisado: casi nada en nariz y labios, mucho en ojos y cráneo
    pasos, y = {}, r
    for k in range(1, 151):
        y = V @ y
        pasos[k] = y
    mezcla = lambda r, k, w: r * (1 - w) + pasos[k] * w
    fina = (1 - rampa(.020, .034, a)) * (1 - rampa(1385, 1440, x[:, 0])) * rampa(615, 650, x[:, 1])
    s = mezcla(pasos[2], 14, 1 - fina)
    s = mezcla(s, 90, 1 - rampa(.8, 1.35, desde(ojo - .005 * ARRIBA, .023, .017)))
    s = mezcla(s, 60, np.clip(rampa(1455, 1540, x[:, 0]) + 1 - rampa(440, 520, x[:, 1]), 0, 1))
    # Retoques de escultura, en milímetros: cuencas más hondas, ojos llenos y labios marcados
    for (px, py, ancho, alto, mm) in RETOQUES:
        s += mm * MM * np.exp(-1.2 * desde(np.array([px * MM, *(ojo + py * MM * ARRIBA)[1:]]), ancho * MM, alto * MM) ** 2)
    # Junto al borde, la coraza nunca queda por debajo de la piel
    s += (1 - rampa(3 * MM, 12 * MM, borde(v))) * np.maximum(pasos[1] - s, 0)
    v = centro + d * s[:, None]
    # Nariz y mandíbula algo más finas que las de la figura, como en la lámina
    x, a = lamina(v), abs(v[:, 0])
    v[:, 0] *= 1 - .22 * (1 - rampa(1440, 1600, x[:, 0])) * (1 - rampa(.012, .032, a)) * rampa(560, 640, x[:, 1]) * (1 - rampa(725, 750, x[:, 1])) - .06 * (1 - rampa(1520, 1620, x[:, 0])) * rampa(640, 800, x[:, 1]) * (1 - rampa(840, 880, x[:, 1]))
    n = normales(v, t)
    if ((v - centro) * n).sum() < 0: t, n = t[:, ::-1], -n
    return v, n, t

# ---------------------------------------------------------------- piezas

BLANCO, FONDO, GRIS, CLARO = (0., 1.), (1., .14), (1., .42), (1., .85)  # metal y tono

def canto(d, r):
    """Perfil redondeado de un borde: 0 a partir de `r` hacia dentro."""
    x = np.clip(1 - d / r, 0, 1)
    return -r * (1 - np.sqrt(np.maximum(1 - x * x, 0)))

def surco(d, ancho, hondo):
    """Ranura de paredes redondeadas alrededor de una línea."""
    x = np.clip((np.abs(d) - ancho) / (ancho * 1.8), 0, 1)
    return -hondo * (1 - np.sqrt(np.maximum(1 - (1 - x) ** 2, 0)))

piezas = {'coraza': [], 'cuello': []}

def pieza(grupo, A, t, dentro, altura, acabado, cortes=(), r=1.2 * MM, muro=5 * MM, sombra=None, afinar=False):
    """Levanta una placa sobre una superficie. A: posición, normal y, en el cuello, la posición relajada y los pesos.
    `dentro` da la distancia al borde, `cortes` las líneas que necesitan vértices propios y `afinar` parte los triángulos en cuatro."""
    if dentro is not None:
        if afinar:
            t, A = recortar(t, dentro(A[:, :3]) > -6 * MM, A)
            A, t = subdividir(A, t)
        A, t = quedarse(A, t, dentro)
        for f in (.12, .45, 1): A, t = partir(A, t, dentro, r * f)
    for campo, valores in cortes:
        for x in valores: A, t = partir(A, t, campo, x)
    A, = recortar(t, np.ones(len(A), bool), A)[1:]
    t = recortar(t, np.ones(t.max() + 1, bool))[0]
    h = lambda v: altura(v) + (canto(dentro(v), r) if dentro else 0)
    v, n = A[:, :3], unir(A[:, 3:6])
    e = .06 * MM
    g = np.stack([(h(v + e * u) - h(v - e * u)) / (2 * e) for u in np.eye(3)], 1)
    g -= (g * n).sum(1, keepdims=True) * n
    nn = unir(n - g)
    alza = h(v)
    met, tono = acabado(v) if callable(acabado) else (np.full(len(v), acabado[0]), np.full(len(v), acabado[1]))
    osc = sombra(v) if sombra else np.zeros(len(v))
    # Pared del borde, que se hunde en lo que tenga debajo
    b = contorno(t)
    if len(b) and muro:
        k = len(v)
        i = np.unique(b)
        pos = np.full(k, -1)
        pos[i] = np.arange(len(i))
        lado = np.zeros((k, 3))
        L = v[b[:, 1]] - v[b[:, 0]]
        c = np.cross(L, n[b[:, 0]] + n[b[:, 1]])
        for x in (0, 1): np.add.at(lado, b[:, x], c)
        lado = unir(lado)
        A = np.concatenate([A, A[i], A[i]])
        nn = np.concatenate([nn, lado[i], lado[i]])
        alza = np.concatenate([alza, alza[i], alza[i] - muro])
        met, tono, osc = (np.concatenate([x, x[i], x[i]]) for x in (met, tono, osc))
        a1, b1 = pos[b[:, 0]] + k, pos[b[:, 1]] + k
        a2, b2 = a1 + len(i), b1 + len(i)
        t = np.concatenate([t, np.stack([a1, a2, b1], 1), np.stack([b1, a2, b2], 1)])
    piezas[grupo].append((A, unir(A[:, 3:6]) * alza[:, None], nn, t, met, tono, osc))

def tornillo(centro, r=2.6 * MM):
    """Altura, cortes y sombra de un tornillo embutido en una placa."""
    d = lambda v: np.linalg.norm(v - centro, axis=1)
    return (lambda v: surco(d(v) - r, .25 * MM, .5 * MM) - .8 * MM * (d(v) < r * .42),
            (d, (r - .5 * MM, r - .25 * MM, r + .25 * MM, r + .5 * MM, r * .42, r * .48)),
            lambda v: np.maximum(np.abs(d(v) - r) < .3 * MM, d(v) < r * .45).astype(float))

# --- coraza de la cabeza
v, n, t = cabeza()
esfera = np.concatenate([v, n], 1)
GROSOR, JUNTA = 2.4 * MM, .36 * MM
def tono_coraza(v):
    x = lamina(v)
    panel = (poligono(x, np.concatenate([SIEN, [(1653, 590)]])) > 0) | (poligono(x, np.concatenate([MEJILLA, [(1600, 900)]])) > 0)
    return np.zeros(len(v)), np.where(panel, .8, 1.)
ra = lambda v: ranura(v) - .7 * MM
pieza('coraza', esfera, t, borde, lambda v: GROSOR + surco(juntas(v), JUNTA, 1. * MM) - .9 * MM * np.clip(.5 - ra(v) / (.4 * MM), 0, 1), tono_coraza,
      [*((lambda v, J_=J_: con_lado(lamina(v), J_), (0,)) for J_ in [*JUNTAS, np.array(RANURA, float)]), (juntas, (JUNTA, JUNTA * 1.35, JUNTA * 2, JUNTA * 2.8)), (ranura, (.5 * MM, .9 * MM))], r=1.7 * MM, muro=6 * MM,
      sombra=lambda v: .7 * np.maximum(juntas(v) < JUNTA * 1.05, ranura(v) < .75 * MM))

# --- discos de las orejas
def disco(lado):
    z, y = escena(*DISCO)
    cerca = esfera[(esfera[:, 0] * lado > .04)]
    fondo = cerca[np.argmin(np.linalg.norm(cerca[:, 1:3] - [y, z], axis=1)), 0] * lado
    eje = unir(np.array([lado, 0, 0]) - .10 * ARRIBA + np.array([0, .0, .04]))
    o = np.array([lado * (fondo - 1 * MM), y, z])
    u = unir(ARRIBA - (ARRIBA @ eje) * eje)
    w = np.cross(eje, u) * lado
    k, m = np.arange(96) / 96 * 2 * np.pi, np.linspace(0, 1, 27)[1:] * RADIO
    P = np.concatenate([[o], (o + m[:, None, None] * (np.cos(k)[None, :, None] * w + np.sin(k)[None, :, None] * u)).reshape(-1, 3)])
    T = [(0, 1 + i, 1 + (i + 1) % 96) for i in range(96)]
    for a in range(25):
        for i in range(96):
            c, e = 1 + a * 96 + i, 1 + a * 96 + (i + 1) % 96
            T += [(c, c + 96, e), (e, c + 96, e + 96)]
    T = np.array(T)
    if normales(P, T)[0] @ eje < 0: T = T[:, ::-1]
    radio = lambda v: np.linalg.norm((v - o) - ((v - o) @ eje)[:, None] * eje, axis=1)
    plano = lambda v: np.stack([(v - o) @ w, (v - o) @ u], 1) / RADIO
    hueco = lambda v: np.min([a_linea(plano(v), np.array(s)) for s in HUECOS], 0) * RADIO
    dentro = lambda v: RADIO * .998 - radio(v)
    pieza('coraza', np.concatenate([P, np.repeat(eje[None], len(P), 0)], 1), T, dentro,
          lambda v: 7.2 * MM + 1.4 * MM * (1 - (radio(v) / RADIO) ** 2) - 1 * MM * np.clip(.5 - (hueco(v) - .9 * MM) / (.4 * MM), 0, 1), (0., .88),
          [*((lambda v, s=s: con_lado(plano(v), np.array(s)), (0,)) for s in HUECOS), (hueco, (.7 * MM, 1.1 * MM))], r=2.6 * MM, muro=16 * MM, sombra=lambda v: (hueco(v) < .95 * MM).astype(float))
disco(1)
disco(-1)
# Fondo tras la articulación: sin orejas, por ahí se vería el otro lado al agachar la cabeza
TRASERO = redondear([(1570, 640), (1700, 640), (1690, 735), (1650, 790), (1570, 790)], 14)
pieza('coraza', esfera, t, lambda v: np.minimum(poligono(lamina(v), TRASERO) * PIXEL, abs(v[:, 0]) - .03), lambda v: -7 * MM + 0 * v[:, 0], FONDO, muro=0)

# --- piel del cuello y del centro de la espalda, más fina, con la que se cortan las demás piezas
cuello = ((p[:, 1] > 1.33) | ((p[:, 1] > 1.02) & (abs(p[:, 0]) < .06) & (p[:, 2] < -.02))) & (p[:, 1] < 1.60) & (abs(p[:, 0]) < .13) & (orejas < .1) & (boca_dentro < .3)
B = np.concatenate([p, normales(p, tri), q, W], 1)
tc, B = recortar(tri, cuello, B)
B, tc = subdividir(B, tc)

def en_piel(*puntos):
    """Lleva unos puntos a la piel más cercana."""
    a = cKDTree(B[:, :3])
    return B[a.query(np.array(puntos))[1], :3]

# Articulación de la mandíbula, bajo el disco: un hueco oscuro, la horquilla y su tapa
FONDO_BIELA = redondear([(1600, 700), (1722, 676), (1728, 712), (1700, 752), (1676, 850), (1600, 868), (1590, 800), (1606, 758)], 14)
HORQUILLA = redondear([(1668, 690), (1720, 676), (1722, 712), (1696, 748), (1680, 800), (1664, 850), (1636, 852), (1652, 800), (1664, 740)], 14)
TAPA = redondear([(1656, 684), (1694, 676), (1692, 740), (1676, 768), (1650, 836), (1616, 852), (1606, 812), (1632, 758)], 14)
CLAVICULA = redondear([(.0100, 1.3925), (.0100, 1.4085), (.0190, 1.4145), (.0330, 1.4205), (.0600, 1.4315), (.0885, 1.4445), (.0850, 1.4330), (.0600, 1.4165), (.0400, 1.4070), (.0280, 1.3970), (.0190, 1.3905)], .004)
ARISTA = np.array([(.010, 1.4030), (.022, 1.4080), (.034, 1.4140), (.060, 1.4255), (.088, 1.4400)])
de_frente = lambda v: np.stack([abs(v[:, 0]), v[:, 1]], 1)
for lado in (1, -1):
    mio = lambda v, l=lado: v[:, 0] * l
    ts, Bs = recortar(tc, B[:, 0] * lado > .006, B)
    def biela(P): return lambda v: np.minimum(poligono(lamina(v), P) * PIXEL, mio(v) - .02)
    pieza('cuello', Bs, ts, biela(FONDO_BIELA), lambda v: 1. * MM + 0 * v[:, 0], FONDO, r=.8 * MM)
    pieza('cuello', Bs, ts, biela(HORQUILLA), lambda v: 3. * MM + 0 * v[:, 0], GRIS, r=1.2 * MM, afinar=True)
    z, y = escena(1654, 738)
    alt, corte, som = tornillo(en_piel((lado * .06, y, z))[0], 3.2 * MM)
    pieza('cuello', Bs, ts, biela(TAPA), lambda v: 5. * MM + alt(v), GRIS, [corte], r=1.4 * MM, muro=6 * MM, sombra=som, afinar=True)

    # Banda blanca: del cuello, tras la mandíbula, a la clavícula. Se abre hacia fuera al llegar abajo
    z, y = escena(1632, 838)
    A0, A1 = np.array([lado * .055, y, z]), np.array([lado * .036, 1.413, .006])
    s = np.linspace(0, 1, 30)[:, None]
    linea = en_piel(*(A0 * (1 - s) + A1 * s))
    for _ in range(40): linea[1:-1] = (linea[:-2] + 2 * linea[1:-1] + linea[2:]) / 4
    ancho = np.interp(s[:, 0], [0, .35, .6, .8, 1], [11, 10, 12.5, 17, 25]) * MM
    def banda(v):
        m = np.full(len(v), -1.)
        for a, b, wa, wb in zip(linea[:-1], linea[1:], ancho[:-1], ancho[1:]):
            e = b - a
            h = np.clip(((v - a) @ e) / (e @ e), 0, 1)
            m = np.maximum(m, wa + (wb - wa) * h - np.linalg.norm(v - a - h[:, None] * e, axis=1))
        # Arriba se corta recta y abajo sigue el borde de la clavícula
        abajo = con_lado(de_frente(v), ARISTA) - 1.5 * MM
        return np.minimum(m, np.minimum((v - linea[0]) @ unir(linea[3] - linea[0]) + 3 * MM, abajo))
    pieza('cuello', Bs, ts, banda, lambda v: 2. * MM + 0 * v[:, 0], BLANCO, r=1.6 * MM)

    # Clavícula de metal, con una arista a lo largo: la cara de arriba es gris y la de abajo, pulida
    delante = lambda v: np.minimum(poligono(de_frente(v), CLAVICULA), v[:, 2] + .05)
    filo = lambda v: con_lado(de_frente(v), ARISTA)
    alt, corte, som = tornillo(en_piel((lado * .0205, 1.4005, .02))[0], 2.2 * MM)
    pieza('cuello', Bs, ts, delante, lambda v: 5. * MM - .35 * np.maximum(filo(v), 0) - .12 * np.maximum(-filo(v), 0) + alt(v), lambda v: (np.ones(len(v)), np.where(filo(v) > .025 * MM, GRIS[1], CLARO[1])), [(filo, (0, .05 * MM)), corte], r=1. * MM, sombra=som, afinar=True)

# Nuca: x hacia los lados e y hacia abajo, en los píxeles de la vista posterior
ALTO_NUCA = 1.5235
def posterior(v): return np.stack([v[:, 0] / PIXEL, (ALTO_NUCA - v[:, 1]) / (PIXEL * .93) + 690], 1)
espejo = lambda P: P + [(-x, y) for x, y in P[::-1]]
def placa(P):
    P = redondear(espejo(P)[1 if P[0][0] == 0 else 0:], 9)
    return lambda v: np.minimum(poligono(posterior(v), P) * PIXEL * .95, -.03 - v[:, 2])
tp, Bp = recortar(tc, B[:, 2] < -.025, B)
liso = lambda h: lambda v: h * MM + 0 * v[:, 0]

# La columna se hunde entre los omóplatos: las placas no bajan al surco, lo cubren
alturas = np.arange(1.03, 1.5, .01)
flanco = np.array([Bp[(abs(Bp[:, 1] - y) < .012) & (abs(abs(Bp[:, 0]) - .034) < .007), 2].mean() for y in alturas])
def surco_dorsal(v):
    hondo = np.clip(v[:, 2] - np.interp(v[:, 1], alturas, flanco), 0, 9 * MM)
    return hondo * (1 - rampa(.026, .038, abs(v[:, 0]))) * rampa(1.10, 1.17, v[:, 1])

# Fuelle oscuro bajo el borde trasero de la coraza: tapa el hueco que se abre cuando agacha la cabeza.
# La coraza va fija a la cabeza y la nuca se queda atrás: el fuelle se hunde donde, al agacharla, asomaría por ella
def hueco_coraza(P):
    d, i = cKDTree(esfera[:, :3]).query(P)
    hasta = GROSOR - 1.4 * MM - ((P - esfera[i, :3]) * esfera[i, 3:6]).sum(1)
    return np.where(borde(P) > -1 * MM, hasta, 1.)
tf, F = recortar(tc, (B[:, 1] > 1.46) & (B[:, 2] < 0), B)
kh = E['huesos'].index('head')
(pa, ra_), (pb, rb) = ((np.array(E[x]['pos'][kh]), np.array(E[x]['rot'][kh])) for x in ('alzada', 'relajada'))
def agachar(Q): return (Q - pb) @ (rb @ ra_.T) + pa  # la pose relajada, vista desde la cabeza
agachada = agachar(F[:, 6:9])
libre = np.min([hueco_coraza(F[:, :3]), hueco_coraza(agachada), np.full(len(F), .8 * MM)], 0)
arbol = cKDTree(F[:, :3])
def alto_fuelle(v):
    d, i = arbol.query(v, 6)
    w = 1 / (d + .2 * MM)
    return (libre[i] * w).sum(1) / w.sum(1)
def fuelle(v): return np.min([borde(v), 34 * MM - borde(v), (lamina(v)[:, 0] - 1645) * PIXEL], 0)
pieza('cuello', F, tf, fuelle, alto_fuelle, FONDO, r=.3 * MM, muro=1 * MM)

# Quince vértebras en galón, de la nuca a la cintura. Las últimas, más finas, se meten bajo el vestido
PASO, ANCHOS = 86, (80, 84, 90, 92, 89, 87, 85, 82, 79, 76, 73, 70, 66, 62, 58)
abajo = 772 + PASO * len(ANCHOS)
pieza('cuello', Bp, tp, placa([(0, 730), (70, 735), (74, 900), (78, 1060), (70, 1400), (50, abajo), (0, abajo)]), lambda v: .9 * MM + surco_dorsal(v), FONDO, r=.8 * MM)
pieza('cuello', Bp, tp, placa([(0, 668), (70, 672), (88, 704), (86, 760), (64, 768), (40, 822), (0, 822)]), liso(3.2), GRIS, r=1.4 * MM)
pieza('cuello', Bp, tp, placa([(0, 712), (56, 712), (47, 742), (0, 742)]), liso(4.4), GRIS, r=1. * MM, afinar=True)
for k, w0 in enumerate(ANCHOS):
    y0, w1 = 772 + PASO * k, w0 + (4 if k < 3 else -1)
    P = [(0, y0 + 64), (34, y0 + 64), (w0 - 16, y0 + 4), (w0, y0), (w1, y0 + 66), (42, y0 + 142), (0, y0 + 142)]
    grueso = 1.3 + .9 * np.clip((12 - k) / 4, 0, 1)
    # Pasado el escote, la última se hunde en la piel: si no, su canto atravesaría el corpiño
    pieza('cuello', Bp, tp, placa(P), lambda v, y0=y0, g=grueso: g * MM * (1 + np.clip((posterior(v)[:, 1] - y0) / 138, 0, 1)) + surco_dorsal(v) - 16 * MM * rampa(2048, 2110, posterior(v)[:, 1]), BLANCO, r=1.2 * MM, afinar=True)
for lado in (1, -1):
    P = redondear([(104 * lado, 1018), (54 * lado, 1084), (46 * lado, 1124), (178 * lado, 1104), (172 * lado, 1076), (128 * lado, 990), (110 * lado, 985)], 10)
    ala = lambda v: np.minimum(poligono(posterior(v), P) * PIXEL, -.03 - v[:, 2])
    alt, corte, som = tornillo(en_piel((lado * 108 * PIXEL, ALTO_NUCA - (1062 - 690) * PIXEL * .93, -.1))[0], 2.2 * MM)
    pieza('cuello', Bp, tp, ala, lambda v: 4.6 * MM + surco_dorsal(v) + alt(v), BLANCO, [corte], r=1.4 * MM, sombra=som, afinar=True)

# ---------------------------------------------------------------- unir y oscurecer los huecos

def juntar(lista):
    k, partes = 0, [[] for _ in range(7)]
    for A, alza, nn, t, met, tono, osc in lista:
        for d, x in zip(partes, (A, alza, nn, t + k, met, tono, osc)): d.append(x)
        k += len(A)
    return [np.concatenate(x) for x in partes]
C, N = juntar(piezas['coraza']), juntar(piezas['cuello'])
# La piel que tapa la coraza sobra
asoma = (fuelle(p) > 1 * MM) & (hueco_coraza(agachar(q)) < -.6 * MM)  # atravesaría la coraza al agachar la cabeza
tapada = (p[:, 1] > 1.48) & (abs(p[:, 0]) < .12) & ((borde(p) > 5 * MM) | asoma | (orejas > .25))
piel = tri[~tapada[tri].any(1) & (p[tri][:, :, 1] > 1.).all(1)]

def cielo(v, n, rayos=36, lejos=.045):
    """Parte del cielo que ve cada punto, entre todas las piezas y la piel."""
    V = [p, C[0][:, :3] + C[1], N[0][:, :3] + N[1]]
    T = [piel, C[3] + len(p), N[3] + len(p) + len(V[1])]
    a = BVHTree.FromPolygons(np.concatenate(V).tolist(), np.concatenate(T).tolist())
    D = unir(np.random.default_rng(1).normal(size=(rayos, 3)))
    r = np.empty(len(v))
    for i in range(len(v)):
        o, s = Vector(v[i] + n[i] * .0004), 0.
        for d in unir(D + n[i] * 1.02):
            h = a.ray_cast(o, Vector(d), lejos)[3]
            s += 1. if h is None else min(1., h / lejos) ** .5 * .55
        r[i] = s / rayos
    return r
AO = [cielo(X[0][:, :3] + X[1], X[2]) for X in (C, N)]
for a, X in zip(AO, (C, N)):
    a += .5 * (vecinos(len(a), X[3]) @ a - a)

# ---------------------------------------------------------------- pose relajada del cuello y archivo

Wn = N[0][:, 9:]
giros = np.array([np.array(b) @ np.array(a).T for a, b in zip(E['alzada']['rot'], E['relajada']['rot'])])
U, _, V = np.linalg.svd(np.einsum('nb,bij->nij', Wn, giros))
G = U @ V
relajada, normal_relajada = N[0][:, 6:9] + np.einsum('nij,nj->ni', G, N[1]), np.einsum('nij,nj->ni', G, N[2])
k = np.argsort(-Wn, 1)[:, :4]
w = np.take_along_axis(Wn, k, 1)
w = np.round(w / w.sum(1, keepdims=True) * 255).astype(int)
w[:, 0] += 255 - w.sum(1)

def ordenar(X, a, *mas):
    """Numera los vértices según aparecen en los triángulos: así los seguidos están cerca y todo se comprime mejor."""
    t = X[3].reshape(-1)
    _, uno = np.unique(t, return_index=True)
    o = np.argsort(uno)
    nuevo = np.empty(len(o), int)
    nuevo[o] = np.arange(len(o))
    return nuevo[X[3]], *(d[o] for d in (X[0][:, :3] + X[1], X[2], np.stack([X[4], X[5], X[6], a], 1), *mas))

def seguido(x):
    """Cada número, como diferencia con el del vértice anterior; primero los bytes bajos y luego los demás."""
    d = np.diff(x.reshape(len(x), -1).astype(int), axis=0, prepend=0).T.ravel()
    d = np.where(d < 0, -2 * d - 1, 2 * d)
    return np.concatenate([d & 255, d >> 8 & 255, d >> 16]).astype('u1')

LO, HI = np.array([-.2, 1., -.25]), np.array([.2, 1.8, .15])
sitio = lambda x: np.clip(np.round((x - LO) / (HI - LO) * 65535), 0, 65535)
giro = lambda x: np.clip(np.round(x * 2047), -2047, 2047)
byte = lambda x: np.round(np.clip(x, 0, 1) * 255)
coraza = ordenar(C, AO[0])
collar = ordenar(N, AO[1], relajada, normal_relajada, k, w)
partes = {}
for nombre, X in ('coraza', coraza), ('cuello', collar):
    partes |= {nombre + 'Idx': X[0].reshape(-1), nombre + 'Pos': sitio(X[1]), nombre + 'Normal': giro(X[2]), nombre + 'Acabado': byte(X[3])}
# Vértices de la piel de la app que quedan bajo la coraza
partes['tapada'] = np.where(tapada[np.load('piel.npy')])[0]
partes |= {'cuelloRelajada': sitio(collar[4]), 'cuelloRelajadaNormal': giro(collar[5]), 'cuelloHueso': collar[6], 'cuelloPeso': collar[7]}
cab, cuerpo = {'lo': LO.tolist(), 'hi': HI.tolist(), 'partes': {}}, b''
for nombre, x in partes.items():
    cab['partes'][nombre] = [len(cuerpo), x.size, x[0].size]  # dónde empieza, cuántos números y cuántos por vértice
    cuerpo += seguido(x).tobytes()
cab = json.dumps(cab, separators=(',', ':')).encode()
with open('androide.bin.gz', 'wb') as f: f.write(gzip.compress(len(cab).to_bytes(4, 'little') + cab + cuerpo, 9, mtime=0))
np.savez('androide.npz', piel=p, pielIdx=piel, coraza=coraza[1], corazaN=coraza[2], corazaIdx=coraza[0], corazaAc=coraza[3], cuello=collar[1], cuelloN=collar[2], cuelloIdx=collar[0], cuelloAc=collar[3], centro=np.array([0, *escena(1600, 640)[::-1]]), arriba=ARRIBA)
print('coraza', len(coraza[1]), len(coraza[0]), 'cuello', len(collar[1]), len(collar[0]), 'MB', round(len(open('androide.bin.gz', 'rb').read()) / 1e6, 2))
