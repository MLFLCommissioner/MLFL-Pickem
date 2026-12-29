# Listening to a take: what was said, where each word is, how his pitch moves. Needs numpy, scipy and sherpa-onnx only, so it also runs on the recording computers.
import re,os,difflib,numpy as np,scipy.signal as ss
SR=24000
ONES='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(); TENS='x x twenty thirty forty fifty sixty seventy eighty ninety'.split()
def num(n): return ONES[n] if n<20 else TENS[n//10]+(' '+ONES[n%10] if n%10 else '')
_r=None
class Words(list):   # (word, when it starts); .end = when its last sound starts
    def __init__(s,*a): super().__init__(*a); s.end=[]
NEAR,DEEP=6.,6.
def hear(a,sr=SR,d=os.environ.get('EARS','/home/claude/voice/m/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8')):
    global _r
    import sherpa_onnx as so
    if _r is None: _r=so.OfflineRecognizer.from_transducer(encoder=d+'/encoder.int8.onnx',decoder=d+'/decoder.int8.onnx',joiner=d+'/joiner.int8.onnx',tokens=d+'/tokens.txt',num_threads=int(os.environ.get('EAR_THREADS',os.cpu_count() or 1)),model_type='nemo_transducer')
    s=_r.create_stream(); s.accept_waveform(sr,np.asarray(a,np.float32)); _r.decode_stream(s); r=s.result; W=[]
    for t,x in zip(r.tokens,r.timestamps):
        if t[:1] in ' ▁' or not W: W.append([t.strip(' ▁'),float(x),float(x),[(t.strip(' ▁'),float(x))]])
        else:
            W[-1][0]+=t; W[-1][3].append((t,float(x)))
            if re.search(r'\w',t): W[-1][2]=float(x)
    V=[]
    for w,x,z,K in W:   # a score comes back as one word, "14-0": "fourteen", "to" and "nothing" each have their own moment
        i=next((q for q,(t,_) in enumerate(K) if t=='-'),None)
        if i and i<len(K)-1 and re.match(r'\d+-\d+\W*$',w): V+=[[w[:w.index('-')],x,K[i-1][1]],['to',K[i][1],K[i][1]],['nothing' if re.match(r'0\W*$',w[w.index('-')+1:]) else w[w.index('-')+1:],K[i+1][1],K[-1][1] if re.search(r'\d',K[-1][0]) else K[-2][1]]]
        else: V.append([w,x,z])
    o=Words()
    for w,x,z in V:
        n=norm(w)
        for i,y in enumerate(n): o.append((y,x+(z-x)*i/max(1,len(n)) if len(n)>1 else x)); o.end.append(z if i==len(n)-1 else o[-1][1])
    return r.text,o
def big(n): return num(n) if n<100 else str(n) if n>999 else ('a' if n<200 else num(n//100))+' hundred'+(' and '+num(n%100) if n%100 else '')   # (150: "a hundred and fifty")
def norm(t):
    t=t.lower().replace('49ers','forty niners'); t=re.sub(r"\b([1-4])(?:st|nd|rd|th)\b",lambda m:{'1':'first','2':'second','3':'third','4':'fourth'}[m[1]],t); t=re.sub(r"(\d+)\s*-\s*0\b",r"\1 to nothing",t); t=re.sub(r"(\d+)\s*-\s*(\d+)",r"\1 to \2",t); t=re.sub(r"\d+(?:st|nd|rd|th)?",lambda m:' '+big(int(re.match(r'\d+',m[0])[0]))+' ',t.lower()); t=re.sub(r'\bone hundred\b','a hundred',t); return re.sub(r"[^a-z' ]",' ',t.replace('-',' ').replace('’',"'")).split()
def env(a,w=.012): n=int(w*SR); return np.sqrt(np.convolve(a*a,np.ones(n)/n,'same')+1e-12)
def f0(a,lo=70,hi=450):   # pitch every 10 ms, in semitones above 100 Hz (nan where there is none)
    b=ss.resample_poly(np.asarray(a,float),1,3); sr=SR//3; b=ss.sosfilt(ss.butter(4,900,'low',fs=sr,output='sos'),b); n=int(.045*sr); h=int(.01*sr); L0,L1=int(sr/hi),int(sr/lo)+1; b=np.pad(b,(n//2,n+L1)); T=(len(a)//3)//h; I=np.arange(T)*h; F=np.stack([b[i:i+n+L1] for i in I]) if T else np.zeros((0,n+L1)); F=F-F[:,:n].mean(1,keepdims=True)
    if not T: return np.zeros(0),np.zeros(0)
    N=n+L1; M=2**int(np.ceil(np.log2(N+n))); A=np.fft.rfft(F[:,:n],M); B=np.fft.rfft(F,M); R=np.fft.irfft(np.conj(A)*B,M)[:,:L1+1]; c=np.cumsum(np.pad(F*F,((0,0),(1,0))),1); E0=c[:,n]; EL=c[:,n:n+L1+1][:,:L1+1]-c[:,:L1+1]; nc=R/np.sqrt(E0[:,None]*EL+1e-9); nc[:,:L0]=-1
    lag=np.arange(L1+1); sc=nc-.012*np.log2(np.maximum(lag,1)/L0); pk=(sc[:,1:-1]>sc[:,:-2])&(sc[:,1:-1]>=sc[:,2:]); K=6; C=np.full((T,K),np.nan); V=np.full((T,K),-9.)
    for t in range(T):
        j=np.where(pk[t])[0]+1; j=j[nc[t,j]>.35]; j=j[np.argsort(-sc[t,j])[:K]]
        for q,l in enumerate(j):
            y0,y1,y2=nc[t,l-1],nc[t,l],nc[t,min(l+1,L1)]; d=.5*(y0-y2)/((y0-2*y1+y2) or 1e-9); C[t,q]=12*np.log2(sr/(l+np.clip(d,-.5,.5))/100); V[t,q]=sc[t,l]
    en=np.sqrt(E0/n); loud=en>max(1e-4,np.percentile(en,95)*.06)   # best path: strong, and not jumping about
    D=np.zeros((T,K+1)); P=np.zeros((T,K+1),int); U=.52
    obs=lambda t:np.append(np.where(np.isnan(C[t])|~loud[t],-9,V[t]),U)
    D[0]=obs(0)
    for t in range(1,T):
        o=obs(t); tr=np.zeros((K+1,K+1)); d=np.abs(C[t][:,None]-C[t-1][None,:]); tr[:K,:K]=-np.where(np.isnan(d),9,.045*d); tr[K,:K]=-.08; tr[:K,K]=-.08; z=D[t-1][None,:]+tr; P[t]=z.argmax(1); D[t]=o+z.max(1)
    p=np.zeros(T,int); p[-1]=D[-1].argmax()
    for t in range(T-1,0,-1): p[t-1]=P[t][p[t]]
    f=np.array([C[t][p[t]] if p[t]<K else np.nan for t in range(T)]); return I/sr,f
def cuts(a,parts,W):
    """parts: what comes before, the piece, what comes after (words). -> (start, end) of the piece and how quiet each cut is (0 = silent)"""
    P=[norm(p) for p in parts]; want=[w for p in P for w in p]; got=[w for w,_ in W]; D=len(a)/SR; e=env(a); pk=np.percentile(e,97); m={}
    for i,j,n in difflib.SequenceMatcher(None,want,got,autojunk=False).get_matching_blocks():
        for q in range(n): m[i+q]=j+q
    o=[0. if P[0] or not W else max(0.,W[0][1]-.16),D if P[2] or not W else min(D,W[-1][1]+1.3)]; Q=[0.,0.]
    for side,k in ((0,len(P[0])),(1,len(P[0])+len(P[1]))):
        if (side==0 and not P[0]) or (side==1 and not P[2]): continue
        nx=m.get(k); pv=m.get(k-1)
        if nx is None and pv is None: return None,None
        t1=W[nx][1] if nx is not None else min(D,W[pv][1]+.6); en=getattr(W,'end',None); t0=(en[pv] if en else W[pv][1])+.03 if pv is not None else max(0,t1-.4); lo=max(0,min(t0,t1-.05),t1-.45); hi=min(D-.02,t1+.09)
        if hi-lo<.06: lo=max(0,hi-.12)
        # the quietest spot close to where the next word starts (a "t" or "k" inside the word before is quiet too, but it's further off)
        s=e[int(lo*SR):int(hi*SR)]; T=lo+np.arange(len(s))/SR; i=int(np.argmin(DEEP*s/pk+NEAR*np.abs(T-(t1-.03)))); q=s[i]; lim=q*1.6+pk*.004; x=i
        while x>0 and s[x-1]<=lim: x-=1
        y=i
        while y<len(s)-1 and s[y+1]<=lim: y+=1
        o[side]=lo+(y if side==0 else x)/SR; Q[side]=float(q/pk)
    if not P[2]:   # it ends when he does, not when the recording does
        i=np.where(e[int(o[0]*SR):int(o[1]*SR)]>pk*.045)[0]
        if len(i): o[1]=min(o[1],o[0]+i[-1]/SR+.12)
    return (o[0],o[1]),Q
_lo=ss.butter(3,[90,700],'band',fs=SR,output='sos'); _hi=ss.butter(3,2500,'high',fs=SR,output='sos')
def clean(a,s,word):
    """A piece that starts with a voiced sound starts when his voice does: the "t" of "left" isn't part of "incomplete". -> the new start"""
    if word[:1] not in 'aeioumnlrwy' or word[:3] in ('one','uni'): return s
    i=int(s*SR); c=np.asarray(a[max(0,i-240):i+int(.32*SR)],float)
    if len(c)<2400: return s
    n=120; f=lambda k:np.sqrt((ss.sosfiltfilt(k,c)[:len(c)//n*n].reshape(-1,n)**2).mean(1)); lo,hi=f(_lo),f(_hi); j=np.where(lo>=.22*np.percentile(lo,92))[0]
    j=[q for q in j if lo[q:q+4].min()>=.16*np.percentile(lo,92)]   # and it stays on
    if not j or j[0]<1: return s
    v=j[0]; b=hi[:v].max() if v else 0
    if b<.12*hi.max() or v*n/SR>.13: return s                       # nothing in front of it, or something else is going on
    return max(s,(max(0,i-240)+v*n)/SR-.004)
def tune(a,s,t,x=None,st=None):   # (start, middle, end, highest) of his pitch in this stretch, and how loud
    if x is None: x,st=f0(a)
    v=st[(x>=s)&(x<=t)]; v=v[~np.isnan(v)]
    if len(v)<8: return None
    v=ss.medfilt(v,5); k=max(3,len(v)//6); en=20*np.log10(env(a,.03)[int(s*SR):int(t*SR)]+1e-6); return [float(np.mean(v[:k])),float(np.median(v)),float(np.mean(v[-k:])),float(np.percentile(v,96)),float(np.percentile(en,90))]
