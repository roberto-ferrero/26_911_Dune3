import numpy as np, json, gzip, sys
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter, minimum_filter
from scipy.interpolate import RegularGridInterpolator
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
ps,ts,us=recorta(p,tri,vis); np.save('piel.npy',us)  # la usa androide.py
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
    k=len(q0); bb=(q0-o)@fr; lado=np.sign(q0[:,0]-RAYA); al=np.clip((bb+.02)/.09,0,1); d=np.outer(np.full(k,1.),-fr)*(1.05-.55*al)[:,None]+up*(.10*al)[:,None]; d[:,0]+=lado*(.16+.40*al)*np.clip((q0[:,2]+.135)/.05,0,1)
    baja=np.clip((-.085-q0[:,2])/.045,0,1)[:,None]; d=d*(1-baja)-up*baja # por detrás, hacia la nuca
    d-=(d*n).sum(1,keepdims=True)*n; return d/np.linalg.norm(d,axis=1,keepdims=True)
# Espalda por debajo de la nuca, sin sus hoyos: donde descansa la melena
rx=np.linspace(-.13,.13,27); ry=np.linspace(1.08,1.56,49); tras=arbol_i[(n0[arbol_i][:,2]<0)&(p[arbol_i,2]<-.02)]; dz,jz=cKDTree(p[tras][:,:2]).query(np.stack(np.meshgrid(rx,ry),-1).reshape(-1,2),k=6)
esp=gaussian_filter(minimum_filter(p[tras][:,2][jz].min(1).reshape(49,27),(5,3)),(2.5,2)); espalda=RegularGridInterpolator((ry,rx),esp,bounds_error=False,fill_value=None)
def coleta(u,w,y):
    """Punto de la melena a la altura `y`: `u` de lado a lado, `w` de la espalda hacia fuera. Se estrecha en la nuca, se abre entre los hombros y acaba en redondo."""
    W=np.interp(y,[1.12,1.17,1.22,1.27,1.33,1.40,1.47,1.52],[.040,.058,.069,.075,.074,.064,.056,.064]); D=np.interp(y,[1.12,1.2,1.3,1.40,1.47,1.52],[.010,.019,.028,.034,.038,.038])
    x=u*W+.004*np.sin((y-1.1)*9); z=espalda(np.stack([np.clip(y,1.09,1.55),np.clip(x,-.12,.12)],-1)); z=np.minimum(z,-.100+.32*np.maximum(1.33-y,0)); z=np.minimum(z,np.interp(y,[1.36,1.42,1.47,1.52],[0,-.103,-.110,-.117]))
    return np.stack([x,y,z-.004-D*np.sqrt(1-.8*u*u)*w],-1)
def rango(x): return (np.argsort(np.argsort(x))+.5)/len(x)
def melena(q0,n,u,w,fin,n_=N,M=44,K=22):
    """De la raíz a la nuca por encima del cráneo, por detrás de la oreja, y de ahí a la espalda."""
    k=len(q0); S=np.sign(q0[:,0]-RAYA); T=coleta(u,w,np.full(k,1.485)); A=np.stack([S*(.078+.006*w),1.606+.35*np.clip(q0[:,1]-1.60,0,.1),np.full(k,-.088)],1)
    por=np.clip((q0[:,2]+.085)/.03,0,1)*np.clip(abs(q0[:,0]-RAYA)/.02,0,1); q=q0.copy(); X=[q0]; atras=np.clip((-.085-q0[:,2])/.045,0,1); v=peinar(q0,n)+n*.12*(1-atras)[:,None]; ya=np.zeros(k,bool); capa=.002+.006*w
    for i in range(1,M):
        por=np.where(q[:,2]<-.080,0,por); meta=A*por[:,None]+T*(1-por)[:,None]; g=meta-q; l=np.linalg.norm(g,axis=1); ya|=(np.linalg.norm(T-q,axis=1)<.013)|(q[:,1]<1.49); g/=np.maximum(l,1e-6)[:,None]
        d,j=arbol.query(q); nn=n0[arbol_i[j]]; g=np.where((d<.03)[:,None],g-nn*np.minimum((g*nn).sum(1),0)[:,None],g); g/=np.maximum(np.linalg.norm(g,axis=1),1e-6)[:,None]
        gira=np.maximum(.05+.23*min(1,i/9),.3*atras)[:,None]; v=v*(1-gira)+g*gira; v/=np.linalg.norm(v,axis=1,keepdims=True); r=q+v*.009; cp=capa*min(1,.15+i*.2)
        for _ in range(2): d,j=arbol.query(r); nn=n0[arbol_i[j]]; h=((r-p[arbol_i[j]])*nn).sum(1); m=(h<cp)&(d<.05); r[m]+=nn[m]*(cp-h)[m][:,None]
        q=np.where(ya[:,None],q,r); X.append(q)
    X=np.stack(X,1); y0=np.minimum(q[:,1]-.012,1.475); ys=y0[:,None]+(fin-y0)[:,None]*np.linspace(0,1,K)[None]; C=coleta(np.repeat(u[:,None],K,1),np.repeat(w[:,None],K,1),ys); X=np.concatenate([X,C],1)
    s_=np.concatenate([np.zeros((k,1)),np.cumsum(np.linalg.norm(np.diff(X,axis=1),axis=2),1)],1)+np.arange(M+K)*1e-9; m_=4*n_; x=np.linspace(0,1,m_); Y=np.stack([[np.interp(x*s_[a_,-1],s_[a_],X[a_,:,c]) for c in range(3)] for a_ in range(k)]).transpose(0,2,1)
    for _ in range(40): Y[:,1:-1]+=.5*(.5*(Y[:,:-2]+Y[:,2:])-Y[:,1:-1])
    return Y[:,np.round(np.linspace(0,m_-1,n_)).astype(int)],s_[:,-1]
def sitio(q0):
    """Lugar de cada raíz en la melena: su lado se conserva y lo de más arriba queda por fuera."""
    u=2*rango(q0[:,0]+rp.normal(0,.012,len(q0)))-1; u=np.sin(u*np.pi/2)*.35+u*.65; w=rango(q0[:,1]-.25*q0[:,2]+rp.normal(0,.02,len(q0))); return u,w,1.155+.045*u*u+rp.normal(0,.009,len(q0))
qg,ng=siembra(G,ar*df*(1+1.6*borde)); ug,wg,fg_=sitio(qg); Pg,base_l=melena(qg,ng,ug,wg,fg_)
q,nn=siembra(H,ar*df**1.4*(1+1.3*borde)); u,w,fin=sitio(q); t=np.linspace(0,1,N); P,largo_=melena(q,nn,u,w,fin+rp.exponential(.016,H)-.012)
# cada hebra va con la guía que cae a su lado, y se arrima a ella hacia la punta para que el pelo haga mechones
cl=cKDTree(np.concatenate([qg*1.2,np.stack([ug*.10,wg*.04],1)],1)).query(np.concatenate([q*1.2,np.stack([u*.10,w*.04],1)],1))[1]
P+=(Pg[cl]-P)*(.42*np.clip((t-.35)/.5,0,1)**1.2)[None,:,None]
# una onda amplia que comparten las hebras vecinas: el pelo se mueve en bloque, sin rizos sueltos
def onda(P,u,w,l,az_):
    s_=l[:,None]*t[None]; ph=s_/.135*6.28+(1.1*u+1.3*w+az_)[:,None]; am=.0135*np.clip((t-.42)/.45,0,1)[None]; P[...,0]+=am*np.sin(ph); P[...,2]+=.45*am*np.cos(ph*.9)
azg=rp.normal(0,.35,G); onda(Pg,ug,wg,base_l,azg); onda(P,u,w,largo_,azg[cl]+rp.normal(0,.08,H))
P+=rp.normal(0,1,(H,1,3))*np.array([.0011,.0,.0008])*np.clip(t*3,0,1)[None,:,None]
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
P=recogido(P,.010)
# ninguna hebra pasa por la cara
cara=np.where((p[:,1]>1.45)&(abs(p[:,0])<.12)&(p[:,2]>-.09)&(pelo<.2))[0]; centro_=cara[abs(p[cara,0])<.05]
d1=cKDTree(p[cara]).query(P[:,4:].reshape(-1,3))[0].reshape(H,-1); d2=cKDTree(p[centro_]).query(P[:,2:].reshape(-1,3))[0].reshape(H,-1)
cruza=((d2<.012).sum(1)>0)|((d1<.007).sum(1)>0)|(np.abs(np.linalg.norm(np.diff(P,axis=1),axis=2)).max(1)>.045)|((((arbol.query(P[:,:9].reshape(-1,3))[0].reshape(H,-1))>.026)&(P[:,:9,2]>-.075)).sum(1)>0); frente=np.where((p[:,1]>1.5)&(p[:,2]>-.06)&(a-umbral<-.007)&(Z['ears']<.3))[0]; cruza|=(cKDTree(p[frente]).query(P[:,1:12].reshape(-1,3))[0].reshape(H,-1)<.0055).any(1); print('cruzan la cara',cruza.sum(),'de',H); P=P[~cruza]; cl=cl[~cruza]
def remuestrear(P,n):
    N=P.shape[1]; x=np.linspace(0,N-1,n); i=np.minimum(x.astype(int),N-2); return P[:,i]*(1-(x-i))[None,:,None]+P[:,i+1]*(x-i)[None,:,None]
# pelusa del nacimiento: cabello corto y fino que rompe la línea de la frente y las sienes
HB=900; pb=ar*np.clip(1-np.abs((a-umbral)[F].mean(1)-.004)/.012,0,1)*(df>.03); qb,nb=siembra(HB,pb); tb=np.linspace(0,1,N); lb=rp.uniform(.006,.020,HB)
vb=peinar(qb,nb)+nb*rp.uniform(.04,.16,(HB,1))+rp.normal(0,.10,(HB,3)); vb/=np.linalg.norm(vb,axis=1,keepdims=True)
PB=qb[:,None]+vb[:,None]*(lb[:,None]*tb[None])[...,None]+np.outer(lb*rp.uniform(0,.15,HB),tb**2)[...,None]*np.array([0,-1.,-.3]); PB=recogido(fuera(PB,.0008,1),.004)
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
