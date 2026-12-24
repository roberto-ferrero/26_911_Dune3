import numpy as np, json, gzip, sys
from scipy.spatial import cKDTree
import scipy.sparse as sp
Z=np.load('malla.npz',allow_pickle=True); p=Z['p'].astype(np.float64); tri=Z['tri']; J={k:np.array(v) for k,v in json.loads(str(Z['J'])).items()}
rng=np.random.default_rng(5)
def normales(p,t):
    f=np.cross(p[t[:,1]]-p[t[:,0]],p[t[:,2]]-p[t[:,0]]); n=np.zeros_like(p)
    for k in range(3): np.add.at(n,t[:,k],f)
    return n/np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-12)
def suavizar(p,t,it,l=.5,m=-.53):
    n=len(p); i=np.concatenate([t[:,0],t[:,1],t[:,2],t[:,1],t[:,2],t[:,0]]); j=np.concatenate([t[:,1],t[:,2],t[:,0],t[:,0],t[:,1],t[:,2]])
    A=sp.csr_matrix((np.ones(len(i)),(i,j)),(n,n)); A.data[:]=1; D=sp.diags(1/np.maximum(np.asarray(A.sum(1)).ravel(),1))@A
    for _ in range(it): p=p+l*(D@p-p); p=p+m*(D@p-p)
    return p
def recorta(p,t,vis,*at):
    f=vis[t].all(1); t=t[f]; u=np.unique(t); mp=np.full(len(p),-1); mp[u]=np.arange(len(u)); return (p[u],mp[t],u)
n0=normales(p,tri)
# --- marco de la cabeza
o=J['head']; up=J['headTop']-o; up/=np.linalg.norm(up); fr=np.cross([1,0,0],up); 
if fr[2]<0: fr=-fr
a=(p-o)@up; b=(p-o)@fr
cabeza=(p[:,1]>1.45)&(abs(p[:,0])<.12)
umbral=np.interp(b,[-.11,-.05,-.01,.02,.045,.07,.09],[-.055,-.05,.012,.036,.066,.088,.094])
pelo=np.clip((a-umbral)/.012+.5,0,1)*cabeza*(1-np.clip(Z['ears']*1.5,0,1))
hombro_=abs(p[:,0])
ojo=(J['eye.L']+J['eye.R'])/2; ea,eb=(ojo-o)@up,(ojo-o)@fr
print('cejas: eje',up.round(4),'altura del ojo',(ojo@up).round(4)) # se pintan en mujer.ts
# --- piel. `abierto` > 0 donde el vestido deja ver la piel; el mismo recorte está en src/escena/mujer.ts
def abierto(q):
    x,y,z=abs(q[:,0]),q[:,1],q[:,2]
    ancho=.125*np.sqrt(np.clip((y-1.085)/.155,0,1))
    return np.where(z<-.03,np.where(y>1.085,ancho-x,-.05),np.maximum(y-1.392-1.6*np.maximum(x-.04,0)**1.5,-.05)-3*np.maximum(x-.12,0))
# --- piel
vis=(p[:,1]>1.03)&((abierto(p)>-.025)|(hombro_>.60)|(p[:,1]>1.44))&(Z['inside_mouth']<.95)
ps,ts,us=recorta(p,tri,vis)
at=np.stack([Z['lips'],Z['fingernails'],Z['eyelids'],pelo],1)[us]
# --- cuerpo del vestido: torso y brazos hasta la muñeca, suavizado y algo separado de la piel
hombro=abs(p[:,0])
vist=(p[:,1]>.97)&((p[:,1]<1.46)|(hombro>.09))&(hombro<.665)&~cabeza
pv,tv,uv=recorta(p,tri,vist)
borde_n=normales(pv,tv)
pv=suavizar(pv,tv,14); torso=np.clip((.17-abs(pv[:,0]))/.05,0,1)[:,None]
pv=pv*(1-torso)+suavizar(pv,tv,160)*torso
# el pecho se cubre con una superficie tensa: media espacial con peso por área, independiente de la densidad de la malla
pecho=np.clip((1.375-pv[:,1])/.06,0,1)*np.clip((pv[:,2]+.02)/.05,0,1)*np.clip((.175-abs(pv[:,0]))/.03,0,1)
pecho*=np.clip((pv[:,1]-1.0)/.06,0,1); pecho=pecho*pecho*(3-2*pecho); ar_=np.zeros(len(pv)); ft=np.linalg.norm(np.cross(pv[tv[:,1]]-pv[tv[:,0]],pv[tv[:,2]]-pv[tv[:,0]]),axis=1)
for c_ in range(3): np.add.at(ar_,tv[:,c_],ft)
for _ in range(2):
    # puntos repartidos por igual sobre la superficie
    f_=tv[rng.choice(len(tv),16000,p=ft/ft.sum())]; u_=rng.random((16000,2)); mm=u_.sum(1)>1; u_[mm]=1-u_[mm]
    S_=pv[f_[:,0]]*(1-u_.sum(1))[:,None]+pv[f_[:,1]]*u_[:,:1]+pv[f_[:,2]]*u_[:,1:]; S_=S_[S_[:,2]>-.03]
    K=cKDTree(S_); q_=np.where(pecho>.001)[0]; dd,jj=K.query(pv[q_],k=900,distance_upper_bound=.075); ok=np.isfinite(dd); jj=np.where(ok,jj,0)
    w_=np.exp(-(np.where(ok,dd,9)/.032)**2); m_=(S_[jj]*w_[...,None]).sum(1)/w_.sum(1,keepdims=True)
    pv[q_]+=(m_-pv[q_])*pecho[q_][:,None]; pv=pv+(suavizar(pv,tv,6,.5,0)-pv)*pecho[:,None]
    pv+=normales(pv,tv)*(.0035*pecho)[:,None]
nv=normales(pv,tv)
def ruido(q,f,s):
    r=np.random.default_rng(s); d=r.normal(size=(14,3)); d/=np.linalg.norm(d,axis=1,keepdims=True); ph=r.uniform(0,6.28,14); return np.sin(q@d.T*f+ph).mean(1)
# arrugas: anillos oblicuos en las mangas, más marcados en codo, axila y muñeca
arr=np.zeros(len(pv))
for S,l in ((1,'L'),(-1,'R')):
    H,C,W=J['upperarm01.'+l],J['lowerarm01.'+l],J['wrist.'+l]
    m=pv[:,0]*S>.15
    s=np.where((pv[:,0]*S<C[0]*S),(pv-H)@(C-H)/np.sum((C-H)**2),1+(pv-C)@(W-C)/np.sum((W-C)**2))
    peso=.35+.9*np.exp(-((s-1.05)/.2)**2)+.7*np.exp(-((s-1.9)/.16)**2)+.8*np.exp(-((s-.05)/.2)**2)
    fase=s*34+3*ruido(pv,16,3)+pv[:,1]*30+pv[:,2]*22*S
    arr+=m*peso*(np.maximum(0,np.sin(fase))**2-.3)*.0026
pv=pv+nv*(.0055+arr)[:,None]
print('piel',len(ps),len(ts),'vestido',len(pv),len(tv))
# --- pose relajada y pesos de cada hueso. El vestido conserva su distancia a la piel y gira con ella
E_=json.loads(str(Z['E'])); q_piel=Z['q'].astype(np.float64); W=Z['W'].astype(np.float64)
Rh=np.array([np.array(b)@np.array(a).T for a,b in zip(E_['alzada']['rot'],E_['relajada']['rot'])])
def relajar(u,extra):
    U,_,V=np.linalg.svd(np.einsum('nb,bij->nij',W[u],Rh)); return q_piel[u]+np.einsum('nij,nj->ni',U@V,extra)
psB=q_piel[us]; pvB=relajar(uv,pv-p[uv])
# en la axila la manga se aplasta contra el cuerpo: se alisa solo lo que se ha movido
axila=np.clip(1-np.linalg.norm(pv-np.stack([np.sign(pv[:,0])*.165,np.full(len(pv),1.33),np.full(len(pv),-.02)],1),axis=1)/.1,0,1)[:,None]**.5
pvB=pvB*(1-axila)+suavizar(pvB,tv,30)*axila
def pesos(u):
    w=W[u]; k=np.argsort(-w,1)[:,:4]; v=np.take_along_axis(w,k,1); v/=v.sum(1,keepdims=True); b=np.round(v*255).astype(int); b[:,0]+=255-b.sum(1); return k.astype('u1'),b.astype('u1')
hP,wP=pesos(us); hV,wV=pesos(uv)
# --- pelo
idx=np.where((pelo>.6))[0]; F=tri[np.isin(tri,idx).all(1)]
ar=np.linalg.norm(np.cross(p[F[:,1]]-p[F[:,0]],p[F[:,2]]-p[F[:,0]]),axis=1); 
linea=1+4*np.clip((.03-np.abs((a-umbral)[F].mean(1)-.015))/.03,0,1); pr=ar*linea
def siembra(k):
    f=F[rng.choice(len(F),k,p=pr/pr.sum())]; u=rng.random((k,2)); m=u.sum(1)>1; u[m]=1-u[m]
    w=np.stack([1-u.sum(1),u[:,0],u[:,1]],1); q=(p[f]*w[...,None]).sum(1); n=(n0[f]*w[...,None]).sum(1); return q,n/np.linalg.norm(n,axis=1,keepdims=True)
arbol_i=np.where((p[:,1]>1.0)&(abs(p[:,0])<.3))[0]; arbol=cKDTree(p[arbol_i]); N=22
def crecer(q0,n,capa,largo,x_fin):
    k=len(q0); P=np.zeros((k,N,3)); P[:,0]=q0; q=q0.copy(); ds=largo/(N-1)
    aa=((q0-o)@up); peinado=np.outer(np.ones(k),-fr*1.0-up*.12)+np.stack([np.sign(q0[:,0])*.12,np.zeros(k),np.zeros(k)],1)
    v=peinado-(peinado*n).sum(1,keepdims=True)*n; v/=np.linalg.norm(v,axis=1,keepdims=True); v=v+n*.06
    for i in range(1,N):
        t=i/(N-1); g=np.array([0,-1.,-.05]); atr=np.stack([(x_fin-q[:,0])*2.2*(t>.25),np.zeros(k),np.zeros(k)],1)
        v=v*.62+(g+atr)*.38; v/=np.linalg.norm(v,axis=1,keepdims=True); q=q+v*ds[:,None]
        for _ in range(2):
            d,j=arbol.query(q); c=p[arbol_i[j]]; nn=n0[arbol_i[j]]; cp=capa*(.3+1.1*t); h=((q-c)*nn).sum(1); m=(h<cp)&(d<.09); q[m]+=nn[m]*(cp-h)[m][:,None]
        v=(q-P[:,i-1]); v/=np.linalg.norm(v,axis=1,keepdims=True); P[:,i]=q
    return P
G=230; qg,ng=siembra(G)
alt=(qg-o)@up; bb=(qg-o)@fr
base_l=(qg[:,1]-1.235)+.15*np.clip((bb+.06)/.15,0,1)+rng.uniform(-.07,.05,G)
capa=.004+.02*rng.random(G)**1.3
Pg=crecer(qg,ng,capa,base_l,np.clip(qg[:,0]*.8+rng.normal(.012,.024,G),-.08,.1))
H=12000; q,nn=siembra(H); d,j=cKDTree(qg).query(q,k=4); w=1/(d+.004)**2; w/=w.sum(1,keepdims=True); cl=j[:,0]
t=np.linspace(0,1,N)
Dg=Pg-Pg[:,:1]; suave=(Dg[j]*w[...,None,None]).sum(1); mechon=Dg[cl]+(qg[cl]-q)[:,None]*np.clip(t*1.5,0,1)[None,:,None]**.8
k=(np.clip((t-.12)/.5,0,1)**.8)[None,:,None]*.97
P=q[:,None]+suave*(1-k)+mechon*k
# rizo de cada mechón y desorden de cada hebra
fg=rng.uniform(0,6.28,G); lam=rng.uniform(.11,.2,G); giro=rng.choice([-1,1],G)
Lg=base_l[cl][:,None]*t[None]; ph=fg[cl][:,None]+giro[cl][:,None]*Lg/lam[cl][:,None]*6.28+rng.normal(0,.22,(H,1))
am=(np.clip((t-.12)/.6,0,1)**1.1)[None]*(.027*rng.uniform(.4,1.4,G)[cl])[:,None]
P[...,0]+=am*np.cos(ph); P[...,2]+=am*np.sin(ph)*.8
sep=rng.normal(0,1,(H,1,3))*(.0022+.0055*np.sin(np.pi*t[None,:,None]**.8)); P+=sep*np.minimum(1,t[None,:,None]*4)
suelta=rng.random(H)<.035; P[suelta&(q[:,2]<-.09)]+=(rng.normal(0,.02,((suelta&(q[:,2]<-.09)).sum(),1,3))*t[None,:,None]**1.3)
corte=np.clip(1-rng.exponential(.06,H),.6,1); 
# acorta hebras al azar para que la punta no quede recta
tt=corte[:,None]*t[None]*(N-1); i0=np.minimum(tt.astype(int),N-2); fr_=(tt-i0)[...,None]; I=np.arange(H)[:,None]; P=P[I,i0]*(1-fr_)+P[I,i0+1]*fr_
P[:,1:]=np.where((abs(P[:,1:,:1])<9),P[:,1:],P[:,1:])
f=P.reshape(-1,3); d,j=arbol.query(f); c=p[arbol_i[j]]; nq=n0[arbol_i[j]]; h=((f-c)*nq).sum(1); m=(h<.003)&(d<.09); m&=np.tile(np.arange(N)>1,H); f[m]+=nq[m]*(.003-h)[m][:,None]; P=f.reshape(H,N,3)
print('pelo y min',P[:,-1,1].min(),np.median(P[:,-1,1]),'x',P[...,0].min(),P[...,0].max(),'z',P[...,2].min())
# ningún mechón cruza la cara ni las orejas
cara=np.where((p[:,1]>1.45)&(abs(p[:,0])<.12)&(p[:,2]>-.09)&(pelo<.2))[0]; dc,_=cKDTree(p[cara]).query(P[:,3:].reshape(-1,3)); cruza=((dc.reshape(H,-1)<.007).sum(1)>0)|(abs(P[...,0]).max(1)>.122)
print('cruzan la cara',cruza.sum()); P=P[~cruza]; cl=cl[~cruza]
# 10.000 hebras de 15 nudos bastan para dibujar
PX=P[:10000]; tn=np.linspace(0,N-1,15); i0=np.minimum(tn.astype(int),N-2); PX=PX[:,i0]*(1-(tn-i0))[None,:,None]+PX[:,i0+1]*(tn-i0)[None,:,None]
for y in (1.6,1.5,1.4,1.3,1.2,1.15): q=P.reshape(-1,3); q=q[abs(q[:,1]-y)<.01]; print('pelo',y,'x',np.percentile(q[:,0],[3,97]).round(3),'z',np.percentile(q[:,2],[3,50,97]).round(3))
# cuánto pelo tapa a cada nudo por fuera: da volumen a los mechones
eje=np.stack([np.zeros(PX.shape[:2]),np.minimum(PX[...,1],1.60),np.full(PX.shape[:2],-.02)],-1); fu=PX-eje; fu/=np.linalg.norm(fu,axis=-1,keepdims=True)
KP=cKDTree(PX.reshape(-1,3)); cu=np.array(KP.query_ball_point((PX+fu*.013).reshape(-1,3),.012,return_length=True)).reshape(PX.shape[:2]).astype(float)
oc=1-np.clip(cu/np.percentile(cu,92),0,1); oc=(oc+np.roll(oc,1,1)+np.roll(oc,-1,1))/3; print('oclusion',np.percentile(oc,[5,50,95]).round(2))
az=rng.random(G)[cl[:10000]]
# --- archivo
redondear=lambda x: {k:redondear(v) for k,v in x.items()} if isinstance(x,dict) else [redondear(v) for v in x] if isinstance(x,list) else round(x,6) if isinstance(x,float) else x
lo=np.array([-1.,.6,-.6]); hi=np.array([1.,1.9,.6]); Q=lambda x:np.clip(np.round((x-lo)/(hi-lo)*65535),0,65535).astype('<u2')
partes=[('pielPos',Q(ps)),('pielAt',np.round(at*255).astype('u1')),('pielRelajada',Q(psB)),('pielHueso',hP),('pielPeso',wP),('pielIdx',ts.astype('<u4')),('vestidoPos',Q(pv)),('vestidoRelajada',Q(pvB)),('vestidoHueso',hV),('vestidoPeso',wV),('vestidoIdx',tv.astype('<u4')),('peloPos',Q(PX)),('peloLuz',np.round(oc*255).astype('u1')),('peloMechon',np.round(az*255).astype('u1'))]
cab={'lo':lo.tolist(),'hi':hi.tolist(),'hebras':PX.shape[0],'nudos':PX.shape[1],'esqueleto':redondear(E_),'partes':[]}; cuerpo=b''
for k,x in partes:
    b_=x.tobytes(); b_+=b'\0'*(-len(b_)%4); cab['partes'].append([k,x.dtype.str[1:],len(cuerpo),x.size]); cuerpo+=b_
j=json.dumps(cab).encode(); j+=b' '*(-len(j)%4)
g=gzip.compress(len(j).to_bytes(4,'little')+j+cuerpo,9,mtime=0); open('figura.bin.gz','wb').write(g); print('MB',len(g)/1e6)
np.savez('armado.npz',psB=psB,pvB=pvB,ps=ps,ts=ts,at=at,pv=pv,tv=tv,P=P)
json.dump({k:np.round(v,4).tolist() for k,v in J.items()},open('puntos.json','w'))
