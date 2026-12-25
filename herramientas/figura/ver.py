import os,bpy,sys,math,numpy as np
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True); A=dict(np.load('armado.npz')); relajada=len(sys.argv)>2; sc=bpy.context.scene
B=lambda p:np.stack([p[...,0],-p[...,2],p[...,1]],-1)
def mat(n,c,r,col=None):
    m=bpy.data.materials.new(n); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(*c,1); b.inputs['Roughness'].default_value=r; return m
def malla(n,p,t,m):
    me=bpy.data.meshes.new(n); me.from_pydata(B(p).tolist(),[],t.tolist()); me.shade_smooth(); ob=bpy.data.objects.new(n,me); me.materials.append(m); sc.collection.objects.link(ob)
if relajada: A['ps'],A['pv']=A['psB'],A['pvB']
malla('piel',A['ps'],A['ts'],mat('p',(.55,.33,.22),.5)); malla('vest',A['pv'],A['tv'],mat('v',(.8,.8,.8),.5))
P=B(A['P']); H,N,_=P.shape; cu=bpy.data.hair_curves.new('h'); cu.add_curves([N]*H); cu.attributes['position'].data.foreach_set('vector',P.astype(np.float32).ravel()); 
ra=cu.attributes.new('radius','FLOAT','POINT'); ra.data.foreach_set('value',np.tile(np.linspace(.00022,.00009,N),H).astype(np.float32)); o=bpy.data.objects.new('h',cu); cu.materials.append(mat('h',(.055,.024,.014),.35)); sc.collection.objects.link(o)
sc.render.engine='CYCLES'; sc.cycles.samples=24; sc.cycles.use_denoising=False; sc.render.resolution_x=620; sc.render.resolution_y=640
for o_ in A['ojos']:
    bpy.ops.mesh.primitive_uv_sphere_add(radius=o_[3],location=B(o_[:3])); bpy.context.object.data.materials.append(mat('o',(.5,.45,.42),.1)); bpy.ops.object.shade_smooth()
V_=B(A['PV']); cu=bpy.data.hair_curves.new('v'); cu.add_curves([V_.shape[1]]*len(V_)); cu.attributes['position'].data.foreach_set('vector',V_.astype(np.float32).ravel()); ra=cu.attributes.new('radius','FLOAT','POINT'); ra.data.foreach_set('value',np.tile(np.linspace(.00009,.00003,V_.shape[1]),len(V_)).astype(np.float32)); o=bpy.data.objects.new('v',cu); cu.materials.append(mat('v2',(.03,.018,.012),.4)); sc.collection.objects.link(o)
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; w.node_tree.nodes['Background'].inputs[1].default_value=9; w.node_tree.nodes['Background'].inputs[0].default_value=(.05,.05,.06,1)
for a,e in ((-40,3),(150,2)):
    l=bpy.data.objects.new('l',bpy.data.lights.new('l','SUN')); l.data.energy=e; l.rotation_euler=(math.radians(50),0,math.radians(a)); sc.collection.objects.link(l)
c=bpy.data.objects.new('c',bpy.data.cameras.new('c')); sc.collection.objects.link(c); sc.camera=c; c.data.lens=60
V={'e':((.6,-3.,1.1),(0,0,1.2)),'o':((-1.1,.25,1.25),(-.2,0,1.2)),'r':((.12,-.75,1.6),(0,0,1.58)),'t':((-.1,1.9,1.6),(0,0,1.4)),'f':((.3,-1.9,1.3),(0,0,1.4)),'s':((1.2,-.3,1.6),(0,0.03,1.5)),'c':((.02,-.75,1.70),(0,-.02,1.61)),'d':((.42,-.62,1.66),(0,0.,1.60))}
for k in sys.argv[1]:
    p,o=V[k]; c.location=p; c.rotation_euler=(Vector(o)-Vector(p)).to_track_quat('-Z','Y').to_euler(); sc.render.filepath=os.path.abspath(f'w_{k}.png'); bpy.ops.render.render(write_still=True)
