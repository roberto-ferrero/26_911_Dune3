"""La cara: mezcla propia de los parámetros de MakeHuman. No reproduce a ninguna persona."""
import os
from bl_ext.user_default.mpfb.services.targetservice import TargetService
MACRO=dict(gender=0.0,age=0.52,muscle=0.45,weight=0.40,proportions=0.85,height=0.62,cupsize=0.42,firmness=0.7,race=dict(asian=0.2,caucasian=0.6,african=0.2))
# Cada lado lleva pesos algo distintos: una cara simétrica parece un maniquí
RASGOS={
 'head/head-oval':.6,'head/head-diamond':.25,'head/head-fat-incr':.1,'head/head-scale-vert-decr':.12,'head/head-scale-horiz-decr':.12,
 'chin/chin-height-decr':.22,'chin/chin-width-decr':.45,'chin/chin-triangle':.58,'chin/chin-prominent-incr':.1,
 'eyes/l-eye-scale-incr':.52,'eyes/r-eye-scale-incr':.5,'eyes/l-eye-corner2-up':.58,'eyes/r-eye-corner2-up':.5,
 'eyes/l-eye-trans-out':.12,'eyes/r-eye-trans-out':.14,'eyes/l-eye-bag-decr':.3,'eyes/r-eye-bag-decr':.3,
 'nose/nose-scale-horiz-decr':.35,'nose/nose-nostrils-width-decr':.2,'nose/nose-point-width-decr':.15,'nose/nose-point-up':.22,'nose/nose-scale-vert-decr':.3,'nose/nose-volume-decr':.1,'nose/nose-greek-decr':.2,
 'mouth/mouth-upperlip-volume-incr':.28,'mouth/mouth-lowerlip-volume-incr':.2,'mouth/mouth-upperlip-height-incr':.4,'mouth/mouth-lowerlip-height-incr':.25,'mouth/mouth-cupidsbow-incr':.3,'mouth/mouth-angles-up':.15,'mouth/mouth-philtrum-volume-incr':.2,
 'cheek/l-cheek-bones-incr':.78,'cheek/r-cheek-bones-incr':.7,'cheek/l-cheek-inner-decr':.35,'cheek/r-cheek-inner-decr':.33,
 'eyebrows/eyebrows-trans-up':.15,'asym/asym-mouth-1-l':.15,'asym/asym-nose-2-r':.12,'asym/asym-brown-1-l':.2,
}
D=os.environ['MPFB']+'/data/targets/'
def cargar(h,ruta,peso,nombre):
    TargetService.load_target(h,D+ruta+'.target.gz',weight=peso,name=nombre)
def aplicar_rasgos(h):
    for k,v in RASGOS.items(): cargar(h,k,v,k.split('/')[-1])
