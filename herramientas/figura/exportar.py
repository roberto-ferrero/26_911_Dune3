import os, bpy, json, numpy as np, gzip
from mathutils import Vector
from PIL import Image
bpy.ops.wm.open_mainfile(filepath=os.path.abspath('figura.blend'))
h=bpy.data.objects['Human']; r=bpy.data.objects['Human.rig']
for m in list(h.modifiers): print(m.type, m.name)
def pestanas():
    '''Vértices de las tiras auxiliares de pestañas, sin máscara ni subdivisión.'''
    apagados=[m for m in h.modifiers if m.type=='MASK' and m.show_viewport]
    for m in apagados: m.show_viewport=False
    e=h.evaluated_get(bpy.context.evaluated_depsgraph_get()); g={x.index:x.name for x in h.vertex_groups if 'eyelashes' in x.name}; r={}
    for v in h.data.vertices:
        for x in v.groups:
            if x.group in g: r.setdefault(g[x.group],[]).append(v.index)
    W_=e.matrix_world; sal={k:np.array([list(W_@e.data.vertices[i].co) for i in v]) for k,v in r.items()}
    car={k:[tuple(v.index(i) for i in f.vertices) for f in h.data.polygons if all(i in v for i in f.vertices)] for k,v in r.items()}
    for m in apagados: m.show_viewport=True
    return sal,car
PEST,CARAS=pestanas()
s=h.modifiers.new('sub','SUBSURF'); s.levels=1; s.render_levels=1
dg=bpy.context.evaluated_depsgraph_get(); e=h.evaluated_get(dg); me=e.to_mesh()
n=len(me.vertices); co=np.empty(n*3,np.float32); me.vertices.foreach_get('co',co); co=co.reshape(-1,3)
M=np.array(e.matrix_world); co=co@M[:3,:3].T+M[:3,3]
me.calc_loop_triangles(); tri=np.empty(len(me.loop_triangles)*3,np.int32); me.loop_triangles.foreach_get('vertices',tri); tri=tri.reshape(-1,3)
uvl=me.uv_layers.active.data; uv=np.empty(len(uvl)*2,np.float32); uvl.foreach_get('uv',uv); uv=uv.reshape(-1,2)
lv=np.empty(len(me.loops),np.int32); me.loops.foreach_get('vertex_index',lv); vuv=np.zeros((n,2),np.float32); vuv[lv]=uv
p=np.stack([co[:,0],co[:,2],-co[:,1]],1)
esc=1.70/(p[:,1].max()-p[:,1].min()); y0=p[:,1].min()
cz=0
def t(v): v=r.matrix_world@v; return np.array([v.x,v.z-y0,-v.y])*esc
p=(p-[0,y0,0])*esc
B=r.pose.bones
# centra las caderas en z=0
c=t(B['spine05'].head); dz=-c[2]; p[:,2]+=dz
J={k:(t(B[k].head)+[0,0,dz]) for k in ['neck01','head','upperarm01.L','lowerarm01.L','wrist.L','finger3-1.L','upperarm01.R','lowerarm01.R','wrist.R','finger3-1.R','upperleg01.L','lowerleg01.L','foot.L','upperleg01.R','lowerleg01.R','foot.R','eye.L','eye.R','spine03','spine01']}
J['punta.L']=t(B['finger3-3.L'].tail)+[0,0,dz]; J['punta.R']=t(B['finger3-3.R'].tail)+[0,0,dz]
J['ojoDir.L']=(t(B['eye.L'].tail)-t(B['eye.L'].head)); J['ojoDir.R']=(t(B['eye.R'].tail)-t(B['eye.R'].head))
J['headTop']=t(B['head'].tail)+[0,0,dz]
print({k:np.round(v,3).tolist() for k,v in J.items()}, 'esc',esc,'n',n,'tri',len(tri))
D=os.environ['MPFB']+'/data/textures/'
def masc(f):
    im=np.asarray(Image.open(D+f).convert('L'),np.float32)/255; H,W=im.shape
    x=np.clip((vuv[:,0]*W).astype(int),0,W-1); y=np.clip(((1-vuv[:,1])*H).astype(int),0,H-1); return im[y,x]
A={k:masc(f'mpfb_{k}.jpg') for k in ['lips','face','fingernails','eyelids','ears','inside-mouth']}
print({k:(v.min(),v.max(),v.mean()) for k,v in A.items()})
# --- esqueleto reducido: a cada hueso del juego van los pesos de los huesos de MakeHuman que se mueven con él
BRAZO=['clavicle','upperarm01','upperarm02','lowerarm01','lowerarm02','wrist']; DEDOS=[f'finger{k}-{j}' for k in range(1,6) for j in (1,2)]
HUESOS=['cuerpo','spine03','spine01']+[b+l for l in ('.L','.R') for b in BRAZO+DEDOS]+['neck01','neck02','head']
PADRE={'spine03':'cuerpo','spine01':'spine03','neck01':'spine01','neck02':'neck01','head':'neck02'}
for l in ('.L','.R'):
    PADRE['clavicle'+l]='spine01'
    for a_,b_ in zip(BRAZO,BRAZO[1:]): PADRE[b_+l]=a_+l
    for k in range(1,6): PADRE[f'finger{k}-1{l}']='wrist'+l; PADRE[f'finger{k}-2{l}']=f'finger{k}-1{l}'
PADRES=[HUESOS.index(PADRE[b]) if b in PADRE else -1 for b in HUESOS]
def dueno(b):
    while b and b.name not in HUESOS: b=b.parent
    return HUESOS.index(b.name) if b else 0
dueno_={g.index:dueno(r.data.bones.get(g.name)) for g in h.vertex_groups if g.name in r.data.bones}
W=np.zeros((n,len(HUESOS)),np.float32)
for v in me.vertices:
    for g in v.groups:
        if g.group in dueno_: W[v.index,dueno_[g.group]]+=g.weight
W[W.sum(1)<1e-4,0]=1
def marcos(B):
    """Posición y giro de cada hueso, en los ejes de Three.js."""
    C=np.array([[1,0,0],[0,0,1],[0,-1,0]]); pos=[[0,0,0]]; rot=[np.eye(3).tolist()]
    for b in HUESOS[1:]:
        pos.append((t(B[b].head)+[0,0,dz]).tolist()); m=np.array((r.matrix_world@B[b].matrix).to_3x3()); m/=np.linalg.norm(m,axis=0); rot.append((C@m).tolist())
    return pos,rot
posA,rotA=marcos(B)
# --- lo que mueve cada gesto de la cara, medido sobre la pose alzada
def evaluar():
    m=h.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); c=np.empty(n*3,np.float32); m.vertices.foreach_get('co',c); c=c.reshape(-1,3)@M[:3,:3].T+M[:3,3]
    return (np.stack([c[:,0],c[:,2],-c[:,1]],1)-[0,y0,0])*esc+[0,0,dz]
def gesto(*claves):
    K=h.data.shape_keys.key_blocks
    for k in claves: K[k].slider_max=1; K[k].value=1
    d=evaluar()-p
    for k in claves: K[k].value=0
    return d
PARP=gesto('cierre-left','cierre-right'); BOCA=gesto('boca'); print('gestos',abs(PARP).max(),abs(BOCA).max())
al=lambda c:(np.stack([c[:,0],c[:,2],-c[:,1]],1)-[0,y0,0])*esc+[0,0,dz]
PEST={k:al(v) for k,v in PEST.items()}
for k,v in PEST.items(): print(k,len(v),len(CARAS[k]),v.min(0).round(4),v.max(0).round(4))
# --- la misma malla en la pose relajada, con la misma escala y el mismo origen
bpy.ops.wm.open_mainfile(filepath=os.path.abspath('relajada.blend'))
h=bpy.data.objects['Human']; r=bpy.data.objects['Human.rig']
s=h.modifiers.new('sub','SUBSURF'); s.levels=1; s.render_levels=1
e=h.evaluated_get(bpy.context.evaluated_depsgraph_get()); me=e.to_mesh(); assert len(me.vertices)==n
q=np.empty(n*3,np.float32); me.vertices.foreach_get('co',q); q=q.reshape(-1,3); M=np.array(e.matrix_world); q=q@M[:3,:3].T+M[:3,3]
q=(np.stack([q[:,0],q[:,2],-q[:,1]],1)-[0,y0,0])*esc+[0,0,dz]
posB,rotB=marcos(r.pose.bones)
pie=p[:,1]<.9; print('las piernas coinciden', abs(p-q)[pie&(abs(p[:,0])<.2)&(q[:,1]<.6)].max())
E_=dict(huesos=HUESOS,padres=PADRES,alzada=dict(pos=posA,rot=rotA),relajada=dict(pos=posB,rot=rotB))
np.savez('malla.npz',p=p,q=q,W=W,parpado=PARP,boca=BOCA,pest=json.dumps({k:[v.tolist(),CARAS[k]] for k,v in PEST.items()}),tri=tri,uv=vuv,**{k.replace('-','_'):v for k,v in A.items()},J=json.dumps({k:v.tolist() for k,v in J.items()}),E=json.dumps(E_))
# cortes del cuerpo a cada altura
br=np.abs(p[:,0])
for y in np.arange(.02,1.72,.08):
    m=(abs(p[:,1]-y)<.012)&(br<.2 if y>1.2 else br<.3)
    q=p[m]
    if len(q): print(round(y,2),'x',q[:,0].min().round(3),q[:,0].max().round(3),'z',q[:,2].min().round(3),q[:,2].max().round(3),len(q))
