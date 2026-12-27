# How hard he hits the T in twenty, thirty, forty... : people let it go soft ("twenny", "thirdy"), a robot doesn't
import re,numpy as np,scipy.signal as ss
SR=24000; TY=re.compile(r'(twenty|thirty|forty|seventy|eighty|ninety)$',re.I)
def lev(y,w=.010): n=int(w*SR); c=np.cumsum(np.concatenate([[0],np.asarray(y,float)**2])); return 10*np.log10((c[n:]-c[:-n])/n+1e-12)[::24]   # every ms
def hard(c,W):
    """c: the take; W: (word, when it starts) for it. -> for each such number, how long the silence before the T is (ms) and how much it hisses against the vowel after it (dB)"""
    L=lev(c); H=lev(ss.sosfilt(ss.butter(4,3800,'high',fs=SR,output='sos'),c)); O=[]
    for i,(w,t) in enumerate(W):
        if not TY.match(w): continue
        a=int(max(0,t-.06)*1000); b=min(len(L),int(((W[i+1][1]+.12) if i+1<len(W) else len(L)/1000)*1000),a+720)
        if b-a<180: continue
        x=L[a:b]; top=x.max(); 
        # every quiet spot with a vowel on both sides; the first sound of the word (and the gap before it) doesn't count
        v=x>top-9; k=np.flatnonzero(v); 
        if not len(k): continue
        r=np.split(k,np.flatnonzero(np.diff(k)>12)+1); r=[z for z in r if len(z)>=22]
        if len(r)<2: O.append((0.,-60.)); continue
        best=(0.,-60.)
        for p,q in zip(r[:-1],r[1:]):
            g=x[p[-1]:q[0]+1]; n=float((g<top-20).sum()); h=float(H[a+p[-1]:a+q[0]+25].max()-x[q].max())
            if g.min()<top-14 and n+max(0,h+40)>best[0]+max(0,best[1]+40): best=(n,h)
        O.append(best)
    return O
soft=lambda o:o[0]<=26 or o[1]<-30
