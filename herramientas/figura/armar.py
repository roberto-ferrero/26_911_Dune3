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
# --- ojos: el globo más grande que cabe bajo los párpados
PARP,BOCA=Z['parpado'].astype(np.float64),Z['boca'].astype(np.float64)*.22
RO={}
for l in 'LR':
    e_=J['eye.'+l]; m=(np.linalg.norm(p-e_,axis=1)<.024)&(p[:,2]>e_[2]+.004)&(Z['inside_mouth']<.5); d_=np.linalg.norm(p[m]-e_,axis=1); RO[l]=float(np.percentile(d_,1.5)-.0003); print('ojo',l,e_.round(4),'radio',round(RO[l],5),d_.min().round(5))
# --- cuánto cielo ve cada punto de la piel: oscurece cuencas, aletas de la nariz, comisuras y orejas
import bpy; from mathutils import Vector; from mathutils.bvhtree import BVHTree
def esfera(c,r,n=12):
    u,v=np.meshgrid(np.linspace(0,2*np.pi,2*n,endpoint=False),np.linspace(.01,np.pi-.01,n)); q=np.stack([np.sin(v)*np.cos(u),np.cos(v),np.sin(v)*np.sin(u)],-1).reshape(-1,3)*r+c
    t=[(i*2*n+j,i*2*n+(j+1)%(2*n),(i+1)*2*n+(j+1)%(2*n),(i+1)*2*n+j) for i in range(n-1) for j in range(2*n)]; return q,[x for a_,b_,c_,d_ in t for x in ((a_,b_,c_),(a_,c_,d_))]
def cielo(q,nq,rayos,lejos):
    V_=[ps]; T_=[ts]; k=len(ps)
    for l in 'LR':
        eq,et=esfera(J['eye.'+l],RO[l]); V_.append(eq); T_.append(np.array(et)+k); k+=len(eq)
    B_=BVHTree.FromPolygons(np.concatenate(V_).tolist(),np.concatenate(T_).tolist()); g=np.random.default_rng(1); D_=g.normal(size=(rayos,3)); D_/=np.linalg.norm(D_,axis=1,keepdims=True); sal=np.ones(len(q))
    for i,(x,n) in enumerate(zip(q,nq)):
        d=D_+n*1.02; d/=np.linalg.norm(d,axis=1,keepdims=True); o=Vector(x+n*.0006); s_=0.
        for r in d:
            h=B_.ray_cast(o,Vector(r),lejos)[3]; s_+=1. if h is None else min(1.,h/lejos)**.5*.6
        sal[i]=s_/rayos
    return sal
np_=normales(p,tri)[us]; ao=np.ones(len(ps)); cab_=np.where(ps[:,1]>1.45)[0]; ao[cab_]=cielo(ps[cab_],np_[cab_],40,.05); man_=np.where(abs(ps[:,0])>.6)[0]; ao[man_]=cielo(ps[man_],np_[man_],24,.04)
A_=sp.csr_matrix((np.ones(len(ts)*2),(np.concatenate([ts[:,0],ts[:,1]]),np.concatenate([ts[:,1],ts[:,2]]))),(len(ps),len(ps))); A_=A_+A_.T; A_.data[:]=1; ao=.5*ao+.5*(A_@ao)/np.maximum(np.asarray(A_.sum(1)).ravel(),1)
print('cielo',np.percentile(ao[cab_],[2,20,50,90]).round(2))
# --- pelo. Las guías se simulan; cada hebra viaja con la suya conservando su sitio en el mechón
rp=np.random.default_rng(11); N=26; NG=16; G=340; H=23000
dens=np.clip((a-umbral+.002)/.016,0,1)*cabeza*(1-np.clip(Z['ears']*1.5,0,1)); F=tri[(dens[tri]>.05).all(1)]
ar=np.linalg.norm(np.cross(p[F[:,1]]-p[F[:,0]],p[F[:,2]]-p[F[:,0]]),axis=1); df=dens[F].mean(1); borde=np.clip(1-np.abs((a-umbral)[F].mean(1)-.014)/.03,0,1)
def siembra(k,pr):
    f=F[rp.choice(len(F),k,p=pr/pr.sum())]; u=rp.random((k,2)); m=u.sum(1)>1; u[m]=1-u[m]
    w=np.stack([1-u.sum(1),u[:,0],u[:,1]],1); q=(p[f]*w[...,None]).sum(1); n=(n0[f]*w[...,None]).sum(1); return q,n/np.linalg.norm(n,axis=1,keepdims=True)
arbol_i=np.where((p[:,1]>1.0)&(abs(p[:,0])<.3))[0]; arbol=cKDTree(p[arbol_i]); RAYA=.012
def peinar(q0,n):
    """Dirección en que se peina cada raíz: desde la raya hacia los lados y atrás."""
    k=len(q0); bb=(q0-o)@fr; lado=np.sign(q0[:,0]-RAYA); al=np.clip((bb+.02)/.09,0,1); d=np.outer(np.full(k,1.),-fr)*(1.05-.55*al)[:,None]+up*(.10*al)[:,None]; d[:,0]+=lado*(.35+.75*al)
    d-=(d*n).sum(1,keepdims=True)*n; return d/np.linalg.norm(d,axis=1,keepdims=True)
def crecer(q0,n,capa,largo,x_fin,z_fin):
    k=len(q0); P=np.zeros((k,N,3)); P[:,0]=q0; q=q0.copy(); ds=largo/(N-1); v=peinar(q0,n)+n*.35; v/=np.linalg.norm(v,axis=1,keepdims=True)
    for i in range(1,N):
        t=i/(N-1); s_=t*largo; cae=np.clip(s_/.09,.12,1)[:,None]*.42; g=np.stack([(x_fin-q[:,0])*2.4*(s_>.07),np.full(k,-1.),(z_fin-q[:,2])*1.6*(s_>.07)],1)
        v=v*(1-cae)+g*cae; v/=np.linalg.norm(v,axis=1,keepdims=True); q=q+v*ds[:,None]
        for _ in range(3):
            d,j=arbol.query(q); c=p[arbol_i[j]]; nn=n0[arbol_i[j]]; cp=capa*np.minimum(1,.12+s_/.045)*(1+.35*t); h=((q-c)*nn).sum(1); m=(h<cp)&(d<.09); q[m]+=nn[m]*(cp-h)[m][:,None]
        v=(q-P[:,i-1]); v/=np.linalg.norm(v,axis=1,keepdims=True); P[:,i]=q
    return P
qg,ng=siembra(G,ar*df*(1+1.6*borde)); bg=(qg-o)@fr
# Unos mechones de la sien caen por delante de la oreja, junto a la cara
sien=(abs(qg[:,0])>.036)&(bg>.012); delante=sien&(rp.random(G)<.62)
base_l=(qg[:,1]-1.225)+.15*np.clip((bg+.06)/.15,0,1)+rp.uniform(-.09,.05,G); base_l=np.where(delante,rp.uniform(.27,.42,G),base_l)
capa=.007+.013*rp.random(G)**1.1; x_fin=np.where(delante,np.sign(qg[:,0])*rp.uniform(.085,.115,G),np.clip(qg[:,0]*1.0+rp.normal(.004,.034,G),-.105,.105)); z_fin=np.where(delante,rp.uniform(.0,.05,G),-.13)
Pg=crecer(qg,ng,capa,base_l,x_fin,z_fin)
q,nn=siembra(H,ar*df**1.4*(1+1.3*borde)); d,j=cKDTree(qg).query(q,k=4); w=1/(d+.004)**2; w/=w.sum(1,keepdims=True)
cl=j[np.arange(H),np.where(rp.random(H)<.8,0,1)]; t=np.linspace(0,1,N)
Dg=Pg-Pg[:,:1]; suave=(Dg[j]*w[...,None,None]).sum(1); mezclado=delante[j].any(1); suave[mezclado]=Dg[cl][mezclado]
mechon=Dg[cl]+(qg[cl]-q)[:,None]*np.clip(t*1.4,0,1)[None,:,None]**.8
k=(np.clip((t-.06)/.5,0,1)**.8)[None,:,None]*.97; P=q[:,None]+suave*(1-k)+mechon*k
# ondas: cada mechón gira en hélice con su paso, y cada hebra se aparta un poco
fg=rp.uniform(0,6.28,G); lam=rp.uniform(.075,.15,G); giro=rp.choice([-1,1],G); rizo=rp.uniform(.45,1.35,G)*np.where(delante,.75,1)
Lg=base_l[cl][:,None]*t[None]; ph=fg[cl][:,None]+giro[cl][:,None]*Lg/lam[cl][:,None]*6.28+rp.normal(0,.3,(H,1))
am=(np.clip((t-.1)/.6,0,1)**.9)[None]*(.019*rizo[cl])[:,None]; P[...,0]+=am*np.cos(ph); P[...,2]+=am*np.sin(ph)*.8; P[...,1]+=am*.35*np.sin(ph*1.0+1)
gro=rp.gamma(2.2,.5,H)[:,None,None]; P+=rp.normal(0,1,(H,1,3))*(.0018+.0048*np.sin(np.pi*t[None,:,None]**.75))*gro*np.minimum(1,t[None,:,None]*5)
# encrespado: ruido suave a lo largo, propio de cada hebra
f1=rp.uniform(0,6.28,(H,3,1)); w1=rp.uniform(9,22,(H,3,1)); P+=(np.sin(w1*t[None,None]+f1)-np.sin(f1)).transpose(0,2,1)*(.0011*np.minimum(1,t*3))[None,:,None]
suelta=np.where(rp.random(H)<.035)[0]; P[suelta]+=(rp.normal(0,.007,(len(suelta),1,3))+n0[arbol_i[arbol.query(q[suelta])[1]]][:,None]*.007)*t[None,:,None]**1.2
corte=np.clip(1-rp.exponential(.09,H),.5,1); tt=corte[:,None]*t[None]*(N-1); i0=np.minimum(tt.astype(int),N-2); fr_=(tt-i0)[...,None]; I=np.arange(H)[:,None]; P=P[I,i0]*(1-fr_)+P[I,i0+1]*fr_
def fuera(P,m0,desde=2):
    f=P.reshape(-1,3); s=P.shape
    for _ in range(2):
        d,j=arbol.query(f); nq=n0[arbol_i[j]]; h=((f-p[arbol_i[j]])*nq).sum(1); m=(h<m0)&(d<.09)&np.tile(np.arange(s[1])>=desde,s[0]); f[m]+=nq[m]*(m0-h)[m][:,None]
    return f.reshape(s)
P=fuera(P,.003)
# el velo recoge el pelo contra la cabeza: en lo alto, nada se separa del cráneo más que la tela
def recogido(P,tope):
    f=P.reshape(-1,3); d,j=arbol.query(f); nq=n0[arbol_i[j]]; h=((f-p[arbol_i[j]])*nq).sum(1); a_=tope+.2*np.clip((1.62-f[:,1])/.10,0,1); s_=.4*a_
    f-=nq*np.where(h>a_-s_,h-(a_-s_+s_*np.tanh((h-a_+s_)/s_)),0)[:,None]; return f.reshape(P.shape)
P=recogido(P,.021)
# solo los mechones de la sien pueden rozar la cara, y ninguno pasa por ojos, nariz o boca
cara=np.where((p[:,1]>1.45)&(abs(p[:,0])<.12)&(p[:,2]>-.09)&(pelo<.2))[0]; centro_=cara[abs(p[cara,0])<.05]
d1=cKDTree(p[cara]).query(P[:,4:].reshape(-1,3))[0].reshape(H,-1); d2=cKDTree(p[centro_]).query(P[:,2:].reshape(-1,3))[0].reshape(H,-1)
cruza=((d2<.012).sum(1)>0)|(((d1<.006).sum(1)>0)&~delante[cl]); print('cruzan la cara',cruza.sum(),'de',H); P=P[~cruza]; cl=cl[~cruza]
def remuestrear(P,n):
    N=P.shape[1]; x=np.linspace(0,N-1,n); i=np.minimum(x.astype(int),N-2); return P[:,i]*(1-(x-i))[None,:,None]+P[:,i+1]*(x-i)[None,:,None]
# pelusa del nacimiento: cabello corto y fino que rompe la línea de la frente y las sienes
HB=1500; pb=ar*np.clip(1-np.abs((a-umbral)[F].mean(1)-.004)/.012,0,1)*(df>.03); qb,nb=siembra(HB,pb); tb=np.linspace(0,1,N); lb=rp.uniform(.008,.045,HB)
vb=peinar(qb,nb)+nb*rp.uniform(.15,.7,(HB,1))+rp.normal(0,.28,(HB,3)); vb/=np.linalg.norm(vb,axis=1,keepdims=True)
PB=qb[:,None]+vb[:,None]*(lb[:,None]*tb[None])[...,None]+np.outer(lb*rp.uniform(-.1,.5,HB),tb**2)[...,None]*np.array([0,-1.,-.3]); PB=recogido(fuera(PB,.0012,1),.010)
PX=np.concatenate([remuestrear(P,NG),remuestrear(PB,NG)]); clx=np.concatenate([cl,cKDTree(qg).query(qb)[1]]); fina=np.concatenate([np.zeros(len(P)),np.ones(HB)])
orden=rp.permutation(len(PX)); PX,clx,fina=PX[orden],clx[orden],fina[orden]; PG=remuestrear(Pg,NG); print('hebras',len(PX),'guías',G,'largo',base_l.min().round(2),base_l.max().round(2))
for y in (1.6,1.5,1.4,1.3,1.2,1.15): q=P.reshape(-1,3); q=q[abs(q[:,1]-y)<.01]; print('pelo',y,'x',np.percentile(q[:,0],[3,97]).round(3),'z',np.percentile(q[:,2],[3,50,97]).round(3))
# cuánto pelo tapa a cada nudo por fuera: da volumen a los mechones
eje=np.stack([np.zeros(PX.shape[:2]),np.minimum(PX[...,1],1.60),np.full(PX.shape[:2],-.03)],-1); fu=PX-eje; fu/=np.linalg.norm(fu,axis=-1,keepdims=True)
KP=cKDTree(PX.reshape(-1,3)); cu=np.array(KP.query_ball_point((PX+fu*.011).reshape(-1,3),.010,return_length=True,workers=-1)).reshape(PX.shape[:2]).astype(float)
oc=1-np.clip(cu/np.percentile(cu,92),0,1); oc=(oc+np.roll(oc,1,1)+np.roll(oc,-1,1))/3; oc=np.where(fina[:,None]>0,np.maximum(oc,.6),oc); print('oclusion',np.percentile(oc,[5,50,95]).round(2))
az=rp.random(G)[clx]*.999
# --- pestañas y cejas: van con la cabeza, y las pestañas bajan con el párpado
piel_i=np.where((p[:,1]>1.55)&(p[:,2]>-.03)&(abs(p[:,0])<.07))[0]; KS=cKDTree(p[piel_i]); PV=[]; DV=[]; TV=[]; NV=7; tv_=np.linspace(0,1,NV)
for k_,(vv,_) in json.loads(str(Z['pest'])).items():
    alta=k_.endswith('2'); S=1 if '-l-' in k_ else -1; e_=J['eye.'+('L' if S>0 else 'R')]; r_=np.array(vv[:13 if alta else 10]); r_=r_[np.argsort(r_[:,0]*S)]; r_=r_[(r_[:,0]*S>.0185)]
    # el borde del párpado se busca en la piel, junto a la tira auxiliar
    cu_=np.r_[0,np.cumsum(np.linalg.norm(np.diff(r_,axis=0),axis=1))]; n_=105 if alta else 55; x=np.sort(rp.uniform(.02,1,n_))*cu_[-1]; R0=np.stack([np.interp(x,cu_,r_[:,c]) for c in range(3)],1); R0+=rp.normal(0,.00022,R0.shape); f_=x/cu_[-1]
    ab=R0-e_; ab/=np.linalg.norm(ab,axis=1,keepdims=True); dirh=ab*np.array([1.0,0,1]); dirh[:,0]+=S*(f_-.45)*.55; dirh/=np.linalg.norm(dirh,axis=1,keepdims=True); dirh+=rp.normal(0,.09,dirh.shape)
    L_=(.0058+.0042*np.sin(np.clip(f_*1.05,0,1)*2.3))*rp.uniform(.72,1.1,n_) if alta else (.003+.0015*f_)*rp.uniform(.6,1.15,n_); sg=1 if alta else -1
    y=(-.12*tv_+.62*tv_**2) if alta else -.35*tv_**1.5+.05*tv_; Q_=R0[:,None]+dirh[:,None]*(L_[:,None]*(tv_-.22*tv_**2)[None])[...,None]; Q_[...,1]+=L_[:,None]*y[None]*(1.15 if alta else 1)
    dd,jj=KS.query(R0,k=4); D0=PARP[piel_i[jj]].mean(1); ang=np.radians(52 if alta else 0)*np.clip(np.linalg.norm(D0,axis=1)/.006,0,1); rel=Q_-R0[:,None]; ca,sa=np.cos(ang)[:,None],np.sin(ang)[:,None]
    D_=np.stack([np.zeros(rel.shape[:2]),rel[...,1]*ca-rel[...,2]*sa*1,rel[...,1]*sa+rel[...,2]*ca],-1); D_[...,1:]-=rel[...,1:]; D_+=D0[:,None]; PV.append(Q_); DV.append(D_); TV.append(np.full(n_,1. if alta else .55))
    print(k_,'cierre medio',np.linalg.norm(D0,axis=1).mean().round(4))
for S in (1,-1):
    e_=J['eye.'+('L' if S>0 else 'R')]; n_=560; u=rp.beta(1.1,1.35,n_); xs=.0085+u*.044; alto=.0218+.0034*np.sin(np.clip((xs-.008)/.044,0,1)*2.5)+.0006*S; ancho_=.0052*np.clip((xs-.004)/.010,.55,1)*np.clip((.056-xs)/.022,.12,1); c_=rp.uniform(-1,1,n_)
    ey=(e_@up)+alto+c_*ancho_*.8; pun=np.zeros((n_,3)); pun[:,0]=xs*S
    # punto de la piel a esa altura y a ese lado
    cand=p[piel_i]; al_=cand@up; j_=np.array([np.argmin((cand[:,0]-xs[i]*S)**2+(al_-ey[i])**2+1e3*(cand[:,2]<.0)) for i in range(n_)]); base=cand[j_]; nb_=n0[piel_i][j_]; base=base+np.stack([xs*S-base[:,0],np.zeros(n_),np.zeros(n_)],1); base+=up*(ey-base@up)[:,None]; base-=nb_*((base-cand[j_])*nb_).sum(1,keepdims=True)
    d_=np.stack([S*(.25+.9*u),np.zeros(n_),np.zeros(n_)],1)+up*((.95-1.35*u)-.35*c_)[:,None]; d_-=(d_*nb_).sum(1,keepdims=True)*nb_; d_/=np.linalg.norm(d_,axis=1,keepdims=True); d_+=nb_*.22+rp.normal(0,.06,(n_,3)); L_=rp.uniform(.0045,.0085,n_)*(1-.5*u)
    Q_=base[:,None]+d_[:,None]*(L_[:,None]*tv_[None])[...,None]-nb_[:,None]*(L_[:,None]*.2*tv_[None]**2)[...,None]-up*(L_[:,None]*.12*u[:,None]*tv_[None]**2)[...,None]; Q_+=nb_[:,None]*.0002; PV.append(Q_); DV.append(np.zeros_like(Q_)); TV.append(np.full(n_,.8))
PV,DV,TV=np.concatenate(PV),np.concatenate(DV),np.concatenate(TV); print('vello',len(PV))
P=np.concatenate([PX[:14000]]) # para ver.py
# --- archivo
redondear=lambda x: {k:redondear(v) for k,v in x.items()} if isinstance(x,dict) else [redondear(v) for v in x] if isinstance(x,list) else round(x,6) if isinstance(x,float) else x
lo=np.array([-1.,.6,-.6]); hi=np.array([1.,1.9,.6]); Q=lambda x:np.clip(np.round((x-lo)/(hi-lo)*65535),0,65535).astype('<u2')
ESC_G=.02; g8=lambda x:np.clip(np.round(x/ESC_G*32767),-32767,32767).astype('<i2')
partes=[('pielPos',Q(ps)),('pielAt',np.round(at*255).astype('u1')),('pielRelajada',Q(psB)),('pielHueso',hP),('pielPeso',wP),('pielIdx',ts.astype('<u4')),('vestidoPos',Q(pv)),('vestidoRelajada',Q(pvB)),('vestidoHueso',hV),('vestidoPeso',wV),('vestidoIdx',tv.astype('<u4')),('peloPos',Q(PX)),('peloLuz',np.round(oc*255).astype('u1')),('peloMechon',np.round(az*255).astype('u1')),('peloGuia',clx.astype('<u2')),('peloFina',fina.astype('u1')),('guiaPos',Q(PG)),
    ('pielCielo',np.round(np.clip(ao,0,1)*255).astype('u1')),('pielParpado',g8(PARP[us])),('pielBoca',g8(BOCA[us])),('velloPos',Q(PV)),('velloParpado',g8(DV)),('velloGrueso',np.round(TV*255).astype('u1'))]
cab={'lo':lo.tolist(),'hi':hi.tolist(),'hebras':PX.shape[0],'nudos':PX.shape[1],'gestos':ESC_G,'vello':list(PV.shape[:2]),'ojos':{'radio':RO,'pos':redondear({k:J['eye.'+k].tolist() for k in 'LR'}),'mira':redondear({k:J['ojoDir.'+k].tolist() for k in 'LR'})},'esqueleto':redondear(E_),'partes':[]}; cuerpo=b''
for k,x in partes:
    b_=x.tobytes(); b_+=b'\0'*(-len(b_)%4); cab['partes'].append([k,x.dtype.str[1:],len(cuerpo),x.size]); cuerpo+=b_
j=json.dumps(cab).encode(); j+=b' '*(-len(j)%4)
g=gzip.compress(len(j).to_bytes(4,'little')+j+cuerpo,9,mtime=0); open('figura.bin.gz','wb').write(g); print('MB',len(g)/1e6)
np.savez('armado.npz',psB=psB,pvB=pvB,ps=ps,ts=ts,at=at,pv=pv,tv=tv,P=P,PV=PV,ojos=np.array([[*J['eye.'+l],RO[l]] for l in 'LR']))
json.dump({k:np.round(v,4).tolist() for k,v in J.items()},open('puntos.json','w'))
