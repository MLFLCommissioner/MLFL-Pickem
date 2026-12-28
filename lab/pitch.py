# Moves his pitch a little without changing the size of his voice: each buzz of the vocal cords is cut out whole and laid down again closer together or further apart (PSOLA).
# Small steps only. What isn't voiced (an "s", a "t", breath) is left exactly as it was.
import numpy as np
def marks(x,sr,t,f,v):
    """one mark per buzz, at the same spot in each: -> list of stretches, each an array of sample numbers"""
    n=len(x); T=np.arange(n)/sr; F=np.interp(T,t,f); r=np.flatnonzero(np.diff(np.concatenate([[0],v.astype(int),[0]]))).reshape(-1,2); O=[]; h=(t[1]-t[0])/2 if len(t)>1 else .008
    for a,b in r:
        s,e=max(0,int((t[a]-h)*sr)),min(n-1,int((t[b-1]+h)*sr))
        if e-s<.022*sr: continue
        c=s+int(np.argmax(np.abs(x[s:e]))); P=lambda i:sr/(100*2**(F[min(n-1,max(0,int(i)))]/12)); L=[c]
        for sg in (1,-1):
            m=c
            while True:
                p=P(m); g=m+sg*p; w=int(p*.55); k=int(p*.18)
                if g-w-k<0 or g+w+k>=n or not s<=g<=e: break
                A=x[int(m)-w:int(m)+w] if int(m)-w>=0 and int(m)+w<=n else None
                if A is None: break
                S=x[int(g)-k-w:int(g)+k+w]; q=np.correlate(S,A,'valid'); en=np.convolve(S*S,np.ones(2*w),'valid')[:len(q)]; j=int(np.argmax(q/np.sqrt(en+1e-9)*(1-.25*(np.abs(np.arange(len(q))-k)/max(1,k))**2))); m=int(g)-k+j
                L.append(m)
        L=np.array(sorted(set(L)));
        if len(L)>=3: O.append(L)
    return O
def move(x,sr,t,f,v,shift):
    """shift: semitones at each of the times t (or one number)"""
    x=np.asarray(x,float); d=np.broadcast_to(np.asarray(shift,float),t.shape); y=x.copy()
    for L in marks(x,sr,t,f,v):
        S=np.diff(L).astype(float); T0=sr/(100*2**(np.interp(L/sr,t,f)/12)); per=np.concatenate([S,S[-1:]]); T0*=np.median(per/T0); q=np.where(np.abs(per/T0-1)<.12,.3*per+.7*T0,T0)/2**(np.interp(L/sr,t,d)/12); out=[float(L[0])]
        while True:
            c=out[-1]; j=min(len(L)-1,max(0,int(np.searchsorted(L,c)))); j0=max(0,j-1); g=(c-L[j0])/max(1,L[j]-L[j0]) if j>j0 else 0; nx=c+(1-g)*q[j0]+g*q[j]
            if nx>L[-1]+.5*q[-1]: break
            out.append(nx)
        if len(out)<3: continue
        C=np.round(out).astype(int); D=np.diff(C); a,b=int(L[0]),int(min(C[-1],len(x)-1)); o=np.zeros(b-a+1); I=np.abs(L[None,:]-np.array(out)[:,None]).argmin(1)
        for k,(c,i) in enumerate(zip(C,I)):   # each buzz fades in from the one before and out to the next, never over more than its own length
            if k:
                w=int(min(D[k-1],S[i-1] if i else S[0])); w=min(w,L[i],c-a); r=.5-.5*np.cos(np.pi*np.arange(w)/w) if w>1 else np.ones(0); o[c-a-len(r):c-a]+=x[L[i]-len(r):L[i]]*r
            if k<len(C)-1:
                w=int(min(D[k],S[i] if i<len(S) else S[-1])); w=min(w,len(x)-L[i],b+1-c); r=.5+.5*np.cos(np.pi*np.arange(w)/w) if w>1 else np.ones(0); o[c-a:c-a+len(r)]+=x[L[i]:L[i]+len(r)]*r
        y[a:b+1]=o; w=int(min(S[-1],len(x)-1-b,len(x)-1-L[I[-1]]))   # the last one runs out into what comes after it
        if w>2: r=.5+.5*np.cos(np.pi*np.arange(w)/w); y[b:b+w]=x[L[I[-1]]:L[I[-1]]+w]*r+x[b:b+w]*(1-r)
    return y
