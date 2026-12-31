# Listens to a whole call: were the words right, and where does each sentence start and stop?
import re,difflib,numpy as np,scipy.signal as ss; import vc,swf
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
def bones(w):   # just the sounds that carry a name: "Achane" and "a chan" come out the same
    w=re.sub('[^a-z]','',w.lower()); w=re.sub('ph','f',w); w=re.sub('ck|q|c(?=[aoukrl]|$)|x','k',w); w=re.sub('gh(?=t|$)','',w); w=re.sub('sch|tch|ch','C',w); w=re.sub('sh|ti(?=on)','S',w); w=re.sub('th','T',w); w=re.sub('c|z','s',w); w=re.sub('dg|j|g(?=[ei])','J',w); w=re.sub('wh','w',w); w=re.sub('[aeiouyhw]','',w); return re.sub(r'(.)\1+',r'\1',w)
SAME={'st':'saint','balls':"ball's",'hand':'handoff','off':'','ok':'okay','gonna':'going'}
def near(a,b):   # 0 the same, 1.3 something else
    if a==b: return 0.
    p,q=bones(a),bones(b); k=max(sim(a,b),.97*sim(p,q) if len(p)>1 and len(q)>1 else 0); return .15 if k>.8 else .35 if k>.64 else .8 if k>.5 else 1.3
def use(P,q,z): a,b,d=z; g=b-a; P[q-1][1]=a+min(.07,g*.5); P[q-1][2]=round(g,3); P[q-1][3]=round(d,1); P[q][0]=b-min(.05,g*.5)
# ---- does each sentence still have all of its words, and nothing of the one next to it? ----
ONE={'st':'saint',"ball's":'ball','balls':'ball','gonna':'going'}; START=set("he he'll that's that'll and second third fourth first so just only good no loss ball from they're throws fires goes quick incomplete in the it's there's here's a an his now then to at of is it".split())
def played(x):
    """the way the page has it: through the small sound file (what's cut off sounds different there)"""
    try:
        import io,sys,subprocess,soundfile as sf
        try: import lameenc
        except ImportError: subprocess.run([sys.executable,'-m','pip','install','-q','lameenc']); import lameenc
        e=lameenc.Encoder(); e.set_bit_rate(40); e.set_in_sample_rate(SR); e.set_channels(1); e.set_quality(2); e.silence(); y=np.asarray(x,float); y=y*.7/max(1e-4,np.abs(y).max()); b=bytes(e.encode((y*32767).astype('<i2').tobytes()))+bytes(e.flush()); z=sf.read(io.BytesIO(b))[0].astype(float); k=min(len(x),len(z),4*SR); n=1
        while n<2*k: n*=2
        c=np.fft.irfft(np.fft.rfft(z[:k+2400],n)*np.conj(np.fft.rfft(y[:k],n)),n); d=int(np.argmax(c[:2400])); z=z[d:d+len(x)]; return np.concatenate([z,np.zeros(len(x)-len(z))]).astype(np.float32)
    except Exception as e: print('!! played',repr(e)[:120],flush=True); return None
def heard(x,a,b):
    z=np.zeros(int(.35*SR),np.float32); y=np.array(x[int(a*SR):int(b*SR)],np.float32); n=min(len(y)//3,int(.01*SR)); m=min(len(y)//3,int(.03*SR)); y[:n]*=np.linspace(0,1,n,dtype=np.float32); y[len(y)-m:]*=np.linspace(1,0,m,dtype=np.float32); s=vc.hear(np.concatenate([z,y,z]))[0]; o=[]
    for h in re.findall(r"[A-Za-z0-9'’.-]+",s):
        for w in vc.norm(h):
            if w=='off' and o and o[-1] in('hand','and','ann'): o[-1]='handoff'
            elif w=='to' and o and o[-1]=='going': pass
            else: o.append(ONE.get(w,w))
    return o
NUM=set(vc.ONES[1:]+vc.TENS[2:]); ALIKE={'two':'to too','four':'for fore fourth','eight':'ate eighth','ten':'tenth','six':'sixth','seven':'seventh','nine':'ninth','eleven':'eleventh','twelve':'twelfth','twenty':'twentieth','thirty':'thirtieth','forty':'fortieth','one':'won','five':'fifth'}
ENDS=re.compile(r"(s|x|ce|se|ze|z|ch|sh|f|st|sts|th)['’]?[.!?,]*$",re.I); HISS=re.compile(r"(s|z|c|f|th|t|j|k|p|sh|v)",re.I)
def behind_s(x):
    """A last "s" often stands a little apart ("Commander|s"), and the silence before it isn't the end of the sentence. -> f(z): where the sentence really ends and the next one starts, if there's a hiss right after z"""
    h=ss.sosfilt(ss.butter(4,3500,'high',fs=SR,output='sos'),x.astype(float)); n=int(.01*SR); A=np.sqrt(np.convolve(x.astype(float)**2,np.ones(n)/n,'same')+1e-12); H=np.sqrt(np.convolve(h*h,np.ones(n)/n,'same')+1e-12); top=np.percentile(A,95); st=int(.005*SR); T=np.arange(0,len(x),st); LA=20*np.log10(A[T]/top); hs=(20*np.log10(H[T]/top)>-26)&(H[T]/A[T]>.6)
    def f(z):
        i=int(round(z*SR/st)); a=[j for j in range(max(0,i-2),min(len(hs),i+10)) if hs[j]]
        if not a or hs[max(0,i-16):max(0,i-1)].sum()>=4: return None
        j=k=a[0]
        while k+1<len(hs) and (hs[k+1] or (k+2<len(hs) and hs[k+2])): k+=1
        if k-j<4: return None
        k=min(k,j+25); b=(k+1)*st/SR+.006; m=k+2
        while m<len(LA) and LA[m]>-28 and m<k+12: m+=1
        m2=m
        while m2<len(LA) and LA[m2]<=-28: m2+=1
        g=(m2-m)*st/SR if m<k+12 else 0; return (m*st/SR+min(.07,g*.5),m2*st/SR-min(.05,g*.5),g,float(LA[m:m2].min())) if g>=.02 else (b,b,0.,0.)
    return f
def edge(want,got,end):
    """0: right at this end of the sentence. 1 or more: a word is missing there, or there's one too many"""
    if end: want,got=want[::-1],got[::-1]
    if not got: return 2.
    best=9.; c=lambda w,g:(.9 if g in START else .1) if w=='*' else (0. if w==g or g in ALIKE.get(w,'').split() or w[-4:]=='teen' and g==w+'th' else 1.) if w in NUM else near(w,g)
    for skip in range(min(3,len(got))):
        for drop in range(min(2,len(want))): best=min(best,sum(1. if g in START or want[min(drop,len(want)-1)]!='*' else .15 for g in got[:skip])+drop+.6*c(want[drop],got[skip])+.4*(min(1.,c(want[drop+1],got[skip+1])) if drop+1<len(want) and skip+1<len(got) else 0.))
    return best
def words(k,t):
    n=k.split('|')[1] if '|' in k else ''; return ['*' if w=='*' or n.isalpha() and len(n)>2 and re.sub('[^a-z]','',w)==n else ONE.get(w,w) for w,_ in toks([(k,t)])]
def ears(x,seg,P,ALT,NM={},ON={},SURE=()):
    """where one sentence ends and the next starts, checked by ear; another silence close by is tried when a word got cut"""
    if any(p[0] is None or p[1] is None for p in P): return
    A=[]; j=0; H={}
    for k,t in seg:   # a name is what it sounded like in the whole call ("complete to Fannin that" isn't right: that's the start of the next sentence)
        o=[]
        for w in words(k,t): o+=(NM.get(j) or ['*']) if w=='*' else [w]; j+=1
        A.append(o)
    y=played(x); y=x if y is None else y
    def e(i,a,b,both):
        o=[0.,0.]
        for v,w in (('y',y),('x',x))[:2 if both else 1]:
            k=(i,round(a,3),round(b,3),v)
            if k not in H: g=heard(w,a,b); H[k]=(edge(A[i],g,0),edge(A[i],g,1))
            o=[max(p,q) for p,q in zip(o,H[k])]
        return o
    for q in range(1,len(P)):
        if not P[q-1][2]: continue   # he ran right on
        # a short silence is listened to twice; and the next word has to start right after it (or it's a silence inside a word)
        f=lambda:max(e(q-1,P[q-1][0],P[q-1][1],P[q-1][2]<.08)[1],e(q,P[q][0],P[q][1],P[q-1][2]<.08)[0])+(.6 if P[q-1][2]<.1 and ON.get(q,0)-P[q][0]-min(.05,P[q-1][2]*.5)>.14 else 0.); b0=f(); keep=(P[q-1][1:],P[q][0])
        if b0>.55 and not (q in SURE and P[q-1][2]>=.15 and b0<1.25):   # (a real pause, right where one belongs: no word was cut there)
            for z in sorted(ALT.get(q,[]),key=lambda z:z[0]-z[1])[:5]:
                if z[1]<=P[q-1][0]+.1 or z[0]>=P[q][1]-.1: continue
                use(P,q,z); b=f()
                if b<b0: b0=b; keep=([*P[q-1][1:]],P[q][0])
                if b<=.55: break
            P[q-1][1:]=keep[0]; P[q][0]=keep[1]
            if b0>.55: P[q-1][3]=0.   # never quite right: these two only go together
def cut(x,seg,listen=True):
    """-> dict(ok, said, bad: words that weren't right, parts: [[start,end,gap,depth],...])"""
    x=np.asarray(x,np.float32); pad=np.zeros(int(.3*SR),np.float32); said,W0=vc.hear(np.concatenate([pad,x,pad])); W=[(w,max(0,t-.3)) for w,t in W0]; want=toks(seg); V=[]; Wend=[]
    for i,(w,t) in enumerate(W):   # one spelling for what sounds the same
        if w=='off' and i and W[i-1][0] in('hand','and','ann'): V[-1]=('handoff',V[-1][1]); Wend[-1]=W0.end[i]; continue
        if w=='to' and i and W[i-1][0]=='going': continue   # ("gonna" is written "going to")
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
    on=np.flatnonzero(L>top-30); s0=float(t[on[0]]) if len(on) else 0.; e0=float(t[on[-1]]) if len(on) else len(x)/SR; P=[[max(0.,s0-.05),None,None,None]]; E=[e-.3 for e in Wend]; ALT={}; ON={}; SURE=set()
    for q in range(1,len(seg)):
        i=next(k for k,(w,p) in enumerate(want) if p==q); l=next((M[k] for k in range(i-1,-1,-1) if k in M),None); r=next((M[k] for k in range(i,len(want)) if k in M),None)
        if l is None or r is None: P[-1][1]=P[-1][1] or None; P.append([None]*4); continue
        ON[q]=W[r][1]; u,v=E[l]-.03,W[r][1]+.02; C=[z for z in Z if u<=z[0]<=v and z[1]<=W[r][1]+.34]
        ALT[q]=[z for z in Z if u-.22<=z[0]<=v+.10 and z[1]<=W[r][1]+.45]
        if not C: C=[z for z in ALT[q] if z[1]-z[0]>=.06 and abs(W[r][1]-z[1])<.25]   # (the speech program's clock can be a little late)
        else: SURE.add(q)
        if not C: c=(E[l]+W[r][1])/2+.12; P[-1][1]=c; P[-1][2]=0.; P[-1][3]=0.; P.append([c,None,None,None]); continue   # he ran right on: these two only go together
        P.append([0.,None,None,None]); use(P,q,max(C,key=lambda z:(z[1]-z[0])-.002*z[2]))
    P[-1][1]=min(len(x)/SR,e0+.10)
    NM={}
    for k in range(n):   # what each name sounded like
        p=max((M[q] for q in M if q<k),default=-1); z=min((M[q] for q in M if q>k),default=m)
        if 0<z-p-1<=4: NM[k]=got[p+1:z]
    if listen:
        F=behind_s(x); say=lambda t:re.sub(r'\{[^}]*?([A-Z]+)\d?\}',lambda m:'es' if m[1] in('S','Z','SH','CH','F','TH') else 'a',t).strip()
        for q in range(1,len(seg)):
            if P[q][0] is None or P[q-1][1] is None or not ENDS.search(say(seg[q-1][1])) or HISS.match(plain(seg[q][1]).strip()): continue
            h=F(P[q-1][1])
            if h: P[q-1][1],P[q][0],P[q-1][2],P[q-1][3]=h; SURE.discard(q)
        ears(x,seg,P,ALT,NM,ON,SURE)
    return dict(said=said,bad=round(bad,2),parts=[[None if v is None else round(v,3) for v in p] for p in P],len=round(float(e0-s0),2))
def dead(x,a,b,text=''):
    """was the last word chopped off? What he says at the very end has to die away before it's silent; now and then the voice program stops in the middle of the sound"""
    H=120; x=np.concatenate([np.asarray(x,np.float32),np.zeros(2400,np.float32)]); n=len(x)//H; L=20*np.log10(np.sqrt((x[:n*H].reshape(n,H)**2).mean(1))+1e-6); s=int(max(0,a)*200); e=min(n,int(b*200)+22)
    if e-s<12: return False
    top=np.percentile(L[s:e],90); k=[i for i in range(s,e) if L[i]>top-55]; w=re.findall(r'[a-z]+',text.lower()) or ['']
    return bool(k) and max(L[max(s,k[-1]-2):k[-1]+1])-top>(-27 if w[-1][-1:] in tuple('tkp') or w[-1]=='six' else -31)
def tone(x,s,e):
    """his pitch in this stretch: (level, where it starts, where it ends), in semitones"""
    c=x[int(max(0,s)*SR):int(e*SR)]; t,f,q=swf.f0(c); n=int(.02*SR); E=np.sqrt(np.convolve(np.asarray(c,float)**2,np.ones(n)/n,'same')); E=E[(t*SR).astype(int).clip(0,len(E)-1)]; ok=(q>.55)&(E>E.max()*.04)
    if ok.sum()<6: return None
    T,F=t[ok],f[ok]; return [round(float(np.median(F)),1),round(float(np.median(F[T<=T[0]+.12])),1),round(float(np.median(F[T>=T[-1]-.12])),1),round(float(np.percentile(F,95)-np.percentile(F,5)),1)]
