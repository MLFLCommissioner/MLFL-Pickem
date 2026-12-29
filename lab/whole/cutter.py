# Listens to a whole call: were the words right, and where does each sentence start and stop?
import re,difflib,numpy as np; import vc,swf
SR=24000; ST=120   # 5 ms steps
plain=lambda t:re.sub(r'\{[^}]*\}','Xname',t)
def toks(seg):
    """the words he should say, each with the part it belongs to; a name spelled in sounds is a wildcard"""
    L=[]
    for i,(k,t) in enumerate(seg):
        for w in re.findall(r"[A-Za-z0-9'’.-]+",plain(t)):
            if 'Xname' in w: L.append(('*',i)); continue
            for x in vc.norm(w): L.append((x,i))
    return L
def lev(x,w=.015):
    n=int(w*SR); c=np.cumsum(np.concatenate([[0],np.asarray(x,float)**2])); i=np.arange(0,max(1,len(x)-n),ST); return i/SR+w/2,10*np.log10((c[np.minimum(i+n,len(x))]-c[i])/n+1e-12)
sim=lambda a,b:difflib.SequenceMatcher(None,a,b).ratio()
from judge import bones
SAME={'st':'saint','balls':"ball's",'hand':'handoff','off':'','ok':'okay','gonna':'going'}
def near(a,b):   # 0 the same, 1.3 something else
    if a==b: return 0.
    p,q=bones(a),bones(b); k=max(sim(a,b),.97*sim(p,q) if len(p)>1 and len(q)>1 else 0); return .15 if k>.8 else .35 if k>.64 else .8 if k>.5 else 1.3
def cut(x,seg,names=()):
    """-> dict(ok, said, bad: words that weren't right, parts: [[start,end,gap,depth],...])"""
    x=np.asarray(x,np.float32); pad=np.zeros(int(.3*SR),np.float32); said,W0=vc.hear(np.concatenate([pad,x,pad])); W=[(w,max(0,t-.3)) for w,t in W0]; want=toks(seg); V=[]; Wend=[]
    for i,(w,t) in enumerate(W):   # one spelling for what sounds the same
        if w=='off' and i and W[i-1][0] in('hand','and','ann'): V[-1]=('handoff',V[-1][1]); Wend[-1]=W0.end[i]; continue
        V.append(({'st':'saint','balls':'ball','gonna':'going'}.get(w,w),t)); Wend.append(W0.end[i])
    W=V; want=[({'st':'saint',"ball's":'ball','gonna':'going'}.get(w,w),i) for w,i in want]; got=[w for w,_ in W]; a=[w for w,_ in want]
    # line the words up (dynamic programming, close words count as the same; a wildcard takes one to three words)
    n,m=len(a),len(got); D=np.full((n+1,m+1),1e9); B={}; D[0,:]=np.arange(m+1)*1.; D[0,0]=0
    for i in range(1,n+1):
        for j in range(0,m+1):
            best=D[i-1,j]+1.,(i-1,j,None)
            if j:
                c=.05 if a[i-1]=='*' else near(a[i-1],got[j-1]); q=D[i-1,j-1]+c
                if q<best[0]: best=q,(i-1,j-1,j-1)
                q=D[i,j-1]+(.3 if a[i-1]=='*' else 1.)
                if q<best[0]: best=q,(i,j-1,None)
            D[i,j]=best[0]; B[i,j]=best[1]
    j=m; i=n; M={}
    while i>0:
        pi,pj,h=B[i,j]
        if h is not None: M[i-1]=h
        i,j=pi,pj
    bad=float(D[n,m]); t,L=lev(x,.01); top=np.percentile(L,95); q=np.concatenate([[0],(L<top-30).astype(int),[0]]); Q=[[float(t[a]),float(t[min(b,len(t)-1)]),float(L[a:b].min()-top)] for a,b in np.flatnonzero(np.diff(q)).reshape(-1,2) if b-a>=3]
    # a closed lip or tongue inside a word is just as quiet as the end of a sentence: only a silence between the two words counts (a faint click in it doesn't end it)
    Z=[]
    for a,b,d in Q:
        if Z and a-Z[-1][1]<.045 and L[(t>=Z[-1][1])&(t<=a)].max(initial=-99)<top-13: Z[-1][1]=b; Z[-1][2]=min(Z[-1][2],d)
        else: Z.append([a,b,d])
    on=np.flatnonzero(L>top-30); s0=float(t[on[0]]) if len(on) else 0.; e0=float(t[on[-1]]) if len(on) else len(x)/SR; P=[[max(0.,s0-.05),None,None,None]]; E=[e-.3 for e in Wend]
    for q in range(1,len(seg)):
        i=next(k for k,(w,p) in enumerate(want) if p==q); l=next((M[k] for k in range(i-1,-1,-1) if k in M),None); r=next((M[k] for k in range(i,len(want)) if k in M),None)
        if l is None or r is None: P[-1][1]=P[-1][1] or None; P.append([None]*4); continue
        u,v=E[l]-.03,W[r][1]+.02; C=[z for z in Z if u<=z[0]<=v and z[1]<=W[r][1]+.34]
        if not C: c=(E[l]+W[r][1])/2+.12; P[-1][1]=c; P[-1][2]=0.; P[-1][3]=0.; P.append([c,None,None,None]); continue   # he ran right on: these two only go together
        a,b,d=max(C,key=lambda z:(z[1]-z[0])+.004*max(-60,-z[2])*-1 if False else (z[1]-z[0])-.002*z[2]); g=b-a; P[-1][1]=a+min(.07,g*.5); P[-1][2]=round(g,3); P[-1][3]=round(d,1); P.append([b-min(.05,g*.5),None,None,None])
    P[-1][1]=min(len(x)/SR,e0+.10); return dict(said=said,bad=round(bad,2),parts=[[None if v is None else round(v,3) for v in p] for p in P],len=round(float(e0-s0),2))
def tone(x,s,e):
    """his pitch in this stretch: (level, where it starts, where it ends), in semitones"""
    c=x[int(max(0,s)*SR):int(e*SR)]; t,f,q=swf.f0(c); n=int(.02*SR); E=np.sqrt(np.convolve(np.asarray(c,float)**2,np.ones(n)/n,'same')); E=E[(t*SR).astype(int).clip(0,len(E)-1)]; ok=(q>.55)&(E>E.max()*.04)
    if ok.sum()<6: return None
    T,F=t[ok],f[ok]; return [round(float(np.median(F)),1),round(float(np.median(F[T<=T[0]+.12])),1),round(float(np.median(F[T>=T[-1]-.12])),1),round(float(np.percentile(F,95)-np.percentile(F,5)),1)]
