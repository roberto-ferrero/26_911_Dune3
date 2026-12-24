import os, bpy, math, sys, numpy as np
from mathutils import Vector, Matrix, Quaternion
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.preferences.addon_enable(module='bl_ext.user_default.mpfb')
from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.targetservice import TargetService
d=dict(gender=0.0,age=0.52,muscle=0.45,weight=0.40,proportions=0.85,height=0.62,cupsize=0.42,firmness=0.7,race=dict(asian=0.2,caucasian=0.6,african=0.2))
h=HumanService.create_human(macro_detail_dict=d, feet_on_ground=True)
r=HumanService.add_builtin_rig(h,'default')
bpy.context.view_layer.update()
zs=[ (h.matrix_world@Vector(v.co)).z for v in h.data.shape_keys.key_blocks[0].data][:13380]
T=lambda x,y,z: Vector((x,-z,y))   # de Three.js a Blender
bpy.context.view_layer.objects.active=r
bpy.ops.object.mode_set(mode='POSE')
P=r.pose.bones
upd=bpy.context.view_layer.update
print('huesos', {b:tuple(round(x,3) for x in P[b].head) for b in ['upperarm01.L','lowerarm01.L','wrist.L','head','neck01','spine03','foot.L']})
CURVA=1
def girar(b,R):
    p=P[b].head.copy()
    P[b].matrix=Matrix.Translation(p)@R.to_matrix().to_4x4()@Matrix.Translation(-p)@P[b].matrix; upd()
def apuntar(b,dirv,hasta=None):
    a=(P[hasta or b].tail-P[b].head).normalized()
    girar(b,a.rotation_difference(dirv.normalized()))
def torcer(b,ang):
    girar(b,Quaternion((P[b].tail-P[b].head).normalized(),math.radians(ang)))
X=Vector((1,0,0))
def posar(tronco,brazos,dedos):
    for b in P: b.matrix_basis.identity()
    upd()
    for b,a in tronco: girar(b,Quaternion(X,math.radians(a)))
    for (s,S),(clav,codo,mun,man,giros) in zip((('.L',1),('.R',-1)),brazos):
        girar('clavicle'+s,Quaternion(Vector((0,1,0)),math.radians(clav*S)))
        apuntar('upperarm01'+s,codo,'upperarm02'+s)
        torcer('upperarm02'+s,giros[0]*S)
        apuntar('lowerarm01'+s,mun,'lowerarm02'+s)
        torcer('lowerarm01'+s,giros[1]*S); torcer('lowerarm02'+s,giros[2]*S)
        apuntar('wrist'+s,man); torcer('wrist'+s,giros[3]*S)
        for k,(a,b_,c_) in dedos.items():
            for j,g in zip((1,2,3),(a,b_,c_)):
                b=f'finger{k}-{j}{s}'; eje=(P['finger5-1'+s].head-P['finger2-1'+s].head).normalized()
                girar(b,Quaternion(eje,math.radians(S*g)))
        apuntar('upperleg01'+s,Vector((-.035*S,-.0,-.45)),'upperleg02'+s)
        apuntar('lowerleg01'+s,Vector((-.015*S,.03,-.42)),'lowerleg02'+s)
def mano(s,S):
    w=P['wrist'+s].head; f=[P[f'finger{k}-1{s}'].head for k in range(1,6)]
    n=(f[1]-w).cross(f[4]-w).normalized()*S
    return n
def guardar(archivo):
    bpy.ops.object.mode_set(mode='OBJECT')
    print(archivo,'normal palma L',mano('.L',1),'R',mano('.R',-1))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(archivo))
    bpy.ops.object.mode_set(mode='POSE')
h['fin']=1
# Pose alzada: brazos extendidos con las palmas arriba y la mirada en alto
TRONCO=[('spine03',-3),('spine02',-3),('spine01',-3)]
posar(TRONCO+[('neck01',-3),('neck02',-3),('head',-7)],
    [(-7,T(.29,-.02,.05),T(.24,.03,.08),T(.12,.04,.03),(-25,-45,-60,-20)),(-7,T(-.29,.0,.03),T(-.23,.07,.06),T(-.11,.07,.02),(-25,-45,-60,-20))],
    {2:(6,14,8),3:(12,20,12),4:(18,24,14),5:(20,24,14)})
guardar('figura.blend')
# Pose relajada: brazos caídos, manos sueltas, cabeza algo baja y ojos cerrados. El tronco no cambia: ahí nace la falda
bpy.ops.object.mode_set(mode='OBJECT')
for lado in ('left','right'):
    TargetService.load_target(h,os.environ['MPFB']+f'/data/targets/expression/units/caucasian/eye-{lado}-closure.target.gz',weight=1.0,name=f'cierre-{lado}')
bpy.ops.object.mode_set(mode='POSE')
posar(TRONCO+[('neck01',4),('neck02',5),('head',12)],
    [(2,T(.115,-.27,-.015),T(.055,-.235,.045),T(.0,-.12,.03),(0,-10,-10,0)),(2,T(-.115,-.27,-.01),T(-.06,-.235,.05),T(.0,-.12,.035),(0,-10,-10,0))],
    {2:(14,20,12),3:(20,26,16),4:(24,30,18),5:(26,30,18)})
guardar('relajada.blend')
