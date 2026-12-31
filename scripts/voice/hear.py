# Did he say the name right? Writes down the sounds he makes (not the words) and compares them with how he was told to say the name (phrases.py), or, for a name
# he reads by himself, with how he says it right most of the time (ears.json). A name that's in neither passes: nobody has looked up how it's said.
import re,json,os,numpy as np
M='facebook/wav2vec2-lv-60-espeak-cv-ft'
# the sounds as the listener writes them -> the way they're written in phrases.py
IPA=dict(x.split('=') for x in '''iː=IY|i=IY|ɪ=IH|ᵻ=IH|eɪ=EY|e=EY|eː=EY|ɛ=EH|æ=AE|a=AA|aː=AA|ɑː=AA|ɑ=AA|ɒ=AA|ɔː=AO|ɔ=AO|oʊ=OW|o=OW|oː=OW|ʊ=UH|uː=UW|u=UW|y=UW|ʌ=AH|ə=AH|ɐ=AH|ɚ=ER|ɜː=ER|əɜ=ER|aɪ=AY|aʊ=AW|ɔɪ=OY|oɪ=OY|oːɹ=AO R|ɔːɹ=AO R|ɑːɹ=AA R|ɛɹ=EH R|ɪɹ=IH R|ʊɹ=UH R|aɪɚ=AY ER|aɪə=AY AH|iə=IY AH|əl=AH L|n̩=AH N|ɾ=T|ɡ=G|b=B|d=D|f=F|h=HH|k=K|l=L|m=M|n=N|ŋ=NG|p=P|ɹ=R|r=R|s=S|ʃ=SH|t=T|θ=TH|ð=DH|v=V|w=W|j=Y|z=Z|ʒ=ZH|tʃ=CH|dʒ=JH|x=K|ɲ=N|ts=T S|i5=IY|ai5=AY|ə5=AH|ɑ5=AA|ou5=OW'''.split('|'))
V={'IY':(0,0),'IH':(1,.7),'EY':(1.2,0),'EH':(2,.7),'AE':(3,.6),'AA':(3.2,2.2),'AO':(2.3,2.8),'OW':(1.4,2.9),'UH':(1,2.3),'UW':(0,2.8),'AH':(2,1.7),'ER':(1.6,1.6),'AY':(3,1.4),'AW':(3,2.1),'OY':(1.8,2.6)}; DI={'EY','AY','AW','OY','OW'}   # where each vowel is in the mouth
K={c:(p,m,v) for c,p,m,v in [('P',0,0,0),('B',0,0,1),('F',.6,1,0),('V',.6,1,1),('TH',1.3,1,0),('DH',1.3,1,1),('T',2,0,0),('D',2,0,1),('S',2,1,0),('Z',2,1,1),('SH',3,1,0),('ZH',3,1,1),('CH',3,.5,0),('JH',3,.5,1),('K',5,0,0),('G',5,0,1),('M',0,2.5,1),('N',2,2.5,1),('NG',5,2.5,1),('L',2,4,1),('R',3,4.4,1),('W',0,4.8,1),('Y',4,4.8,1),('HH',6,1.4,0)]}   # and each consonant: where, how, with or without the voice
SAME={tuple(x.split()) for x in 'AA AO|AO AA|AO ER|AH ER|AW AE|AW AA|IY IH|IY EY|OW AO|OY OW|OY AO|UH AH|UH OW|UH AO|UH UW|UH ER|UW OW|UW UH|ER AH|ER AO|IH EH|EH IH|EH AE|AE EH|AH AA|AA AH|AH EH|EH AH|K CH|T CH|D JH|B V|V B|M B|M DH|N DH|N D|B P|P B|D T|T D|G K|K G|Z S|S Z|P F|D DH|JH ZH|JH CH|SH CH|T TH|TH F|V DH|V F|F V'.split('|')}   # (told, heard) what this listener mixes up all the time: not his mistakes (short vowels next to an m, n or k above all: measured, they were what they should be)
def cost(a,b):
    if a==b: return 0
    if (a,b) in SAME: return .1
    if a in V and b in V: (x,y),(u,w)=V[a],V[b]; return min(1,((x-u)**2+(y-w)**2)**.5*.34+(.18 if (a in DI)!=(b in DI) else 0))
    if a in K and b in K: (p,m,v),(q,n,u)=K[a],K[b]; return min(1,.22*abs(p-q)+.3*abs(m-n)+.25*abs(v-u))
    return .25 if {a,b}<={'ER','R'} else 1
gap=lambda x:.35 if x in('AH','HH') else .5 if x in('R','T','D','IH','Y') else .8
def off(ref,h,sure=None):
    """how far what's heard is from the name (0: just like it; over .3: another vowel where the weight is, a j for a g, or something worse).   ref: "SH AH1 K"; sure: how sure the listener is of each sound"""
    f=ref.split(); r=[re.sub(r'\d','',x) for x in f]; n,m=len(r),len(h); D=[[0]*(m+1) for _ in range(n+1)]; B={}
    lost=lambda i:.1 if r[i-1]=='R' and i>1 and r[i-2] in V else gap(r[i-1])   # (it hardly ever writes the r in "Pierce" or "Blair")
    def c(i,b):
        a=r[i-1]; nx=r[i] if i<n else ''
        if a in V and b in V and (nx=='R' and {a,b}<={'EH','AE','EY','IH','IY','ER','AH'} or nx in('M','N','NG') and (a,b)==('EH','AE') or f[i-1][-1]=='0' and (a in('AH','IH') and b in('AH','IH','EH','ER','UH','AE') or b in('AH','IH'))): return min(.1,cost(a,b))
        return cost(a,b)
    more=lambda i,b:.1 if i and r[i-1]=='ER' and b=='R' else gap(b)
    for i in range(1,n+1):
        D[i][0]=D[i-1][0]+lost(i); B[i,0]=1
        for j in range(1,m+1): D[i][j],B[i,j]=min((D[i-1][j-1]+c(i,h[j-1]),0),(D[i-1][j]+lost(i),1),(D[i][j-1]+more(i,h[j-1]),2))
    j=min(range(m+1),key=lambda j:D[n][j]); t=D[n][j]; i=n; w=0
    while i>0:   # one sound that's clearly another one counts by itself, most of all the vowel that carries the weight
        o=B[i,j]
        if o==0: w=max(w,c(i,h[j-1])*(1 if f[i-1][-1]=='1' else .6)*(1 if not sure else min(1,max(0,(sure[j-1]-.3)/.3)))); i-=1; j-=1   # (something it isn't sure of itself doesn't count, or not as much)
        elif o==1: w=max(w,lost(i)*(.8 if f[i-1][-1]=='1' else .2 if i==n or i==1 else .4)); i-=1
        else: w=max(w,more(i,h[j-1])*.4); j-=1
    return round(max(t/(n+1),w),2)
_C=None
MORE=dict(x.split('=') for x in 'handoff=HH AE N D AO F|gonna=G AH N AH|downfield=D AW N F IY L D|commanders=K AH M AE N D ER Z|shotgun=SH AA T G AH N|touchback=T AH CH B AE K|timeout=T AY M AW T|midfield=M IH D F IY L D|crossbar=K R AO S B AA R|uprights=AH P R AY T S|holdup=HH OW L D AH P|scrimmage=S K R IH M IH JH|incompletion=IH N K AH M P L IY SH AH N|roughness=R AH F N AH S|offside=AO F S AY D|offsides=AO F S AY D Z|onside=AO N S AY D|niners=N AY N ER Z'.split('|'))   # (words of his that aren't in the dictionary)
def told(text):
    """what he was told to say: the sounds of each word, None for a word nobody knows the sounds of"""
    global _C
    if _C is None: import cmudict; _C=cmudict.dict()
    o=[]; bare=lambda L:[re.sub(r'\d','',q) for q in L]
    for w in re.findall(r"\{[^}]*\}|[A-Za-z'’]+",text):
        if w[0]=='{': o.append(bare(w[1:-1].split())); continue
        w=w.lower().replace('’',"'").strip("'"); v=_C.get(w) or _C.get(w.replace("'",'')); o.append(MORE[w].split() if w in MORE else bare(v[0]) if v else bare(_C[w[:-2]][0])+['Z'] if w.endswith("'s") and w[:-2] in _C else None)
    return o
def flat(W):   # the sounds of a sentence the way the listener writes them: no r after a vowel, "le" as one
    o=[p for w in W if w for p in w]; r=[]
    for i,p in enumerate(o):
        nx=o[i+1] if i+1<len(o) else ''
        if p=='R' and i and o[i-1] in V and nx not in V: continue
        if p=='AH' and nx=='L' and i and (i+2>=len(o) or o[i+2] not in V): continue
        r.append(p)
    return r
def spans(LP,T):
    """which 20 ms steps belong to which sound (the best way to fit what he should say on what's heard)"""
    L=len(T); S=2*L+1; F=len(LP); lab=np.zeros(S,int); lab[1::2]=T
    if F<L+2: return None
    D=np.full(S,-1e9); D[0]=LP[0,0]; D[1]=LP[0,lab[1]]; B=np.zeros((F,S),np.int8); same=np.zeros(S,bool); same[3::2]=np.array(T[1:])==np.array(T[:-1]); odd=np.arange(S)%2==1
    for f in range(1,F):
        c=np.where(odd&~same,np.concatenate([[-1e9,-1e9],D[:-2]]),-1e9); X=np.stack([D,np.concatenate([[-1e9],D[:-1]]),c]); k=X.argmax(0); D=X[k,np.arange(S)]+LP[f,lab]; B[f]=k
    s=S-1 if D[S-1]>D[S-2] else S-2; o=[None]*L
    for f in range(F-1,-1,-1):
        if s%2: i=s//2; o[i]=(f,o[i][1]) if o[i] else (f,f)
        s-=int(B[f,s])
    return o
def edge(ref,h,end):
    """one end of a sentence: how far is what's heard there from what should be there (something extra counts too)"""
    if end: ref,h=ref[::-1],h[::-1]
    n,k=len(ref),min(len(h),len(ref)+5); D=np.zeros((n+1,k+1)); D[0,1:]=np.cumsum([gap(q) for q in h[:k]]); D[1:,0]=np.cumsum([gap(q) for q in ref])
    for i in range(1,n+1):
        for j in range(1,k+1): D[i,j]=min(D[i-1,j-1]+cost(ref[i-1],h[j-1]),D[i-1,j]+gap(ref[i-1]),D[i,j-1]+gap(h[j-1]))
    return float(D[n].min())
class Ear:
    def __init__(self):
        import torch; from huggingface_hub import hf_hub_download; from transformers import Wav2Vec2ForCTC
        self.t=torch; self.v={i:x for x,i in json.load(open(hf_hub_download(M,'vocab.json'))).items()}; self.m=Wav2Vec2ForCTC.from_pretrained(M).eval()
    def hear(self,x):   # x: 16 kHz -> the sounds, and how sure it is of each
        P=self.feel(x); k=P.argmax(-1).tolist(); o=[]; q=[]; last=-1; n=0
        for f,c in enumerate(k):
            if self.v[c][0]!='<':
                if c!=last: y=IPA.get(self.v[c],IPA.get(re.sub('[ːˈˌ̩̃]','',self.v[c]),'')).split(); n=len(y); o+=y; q+=[float(P[f,c])]*n
                elif n: q[-n:]=[max(q[-1],float(P[f,c]))]*n
            last=c
        return o,q
    def names(self,a,sr,seg,parts):
        """for each sentence of a call: how far off the name in it is, or None (no name in it, or one that can't be checked)"""
        import scipy.signal as ss; R=[]; S=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'ears.json')))
        for (k,w),p in zip(seg,parts):
            N=re.findall(r'\{([^}]*)\}',w) or [S[n] for n in k.split('|')[1:2] if n in S]
            if not N or p[0] is None or p[1] is None: R.append(None); continue
            x=a[max(0,int((p[0]-.03)*sr)):int((p[1]+.08)*sr)]; h,q=self.hear(ss.resample_poly(x,16000,sr)); R.append(max(off(n,h,q) for n in N))
        return R
    # ---- where does each sentence really end? A "t" at the end often comes a moment after a silence ("going lef|t"), and when he runs right on there's no silence at all. ----
    def feel(self,x):   # how much each 20 ms sounds like each sound
        t=self.t; x=np.pad(np.asarray(x,np.float32),(1600,1600)); x=(x-x.mean())/(x.std()+1e-7)
        with t.no_grad(): return t.softmax(self.m(t.from_numpy(x.astype(np.float32))[None]).logits[0],-1).numpy()
    def ends(self,a,sr,seg,parts,cut):
        """moves a cut that took a sound away from the end of a sentence (or from the start of the next one) to where that sentence ends, if it's better there by ear.   -> how many"""
        import scipy.signal as ss; from fractions import Fraction
        S=[told(w) for _,w in seg]; n=0
        if len(seg)<2 or any(p[0] is None or p[1] is None for p in parts) or any(not s or not flat(s) for s in S): return 0
        PH=sorted({x for v in IPA.values() for x in v.split()}); IX={p:i+1 for i,p in enumerate(PH)}; CL=np.zeros((len(self.v),len(PH)+1),np.float32)
        for i,c in self.v.items():
            v=IPA.get(c,IPA.get(re.sub('[ːˈˌ̩̃]','',c),'')).split()
            if c=='<pad>': CL[i,0]=1
            elif v: CL[i,IX['L' if v==['AH','L'] else v[0]]]=1
        r=Fraction(16000,sr); x=ss.resample_poly(np.asarray(a,float),r.numerator,r.denominator); LP=np.log(self.feel(x)@CL+1e-6); X=[flat(s) for s in S]; sp=spans(LP,[IX[p] for s in X for p in s]); lo=0
        if sp is None: return 0
        e=10*np.log10(np.convolve(x*x,np.ones(160)/160,'same')[::80]+1e-9); top=np.percentile(e,95)   # 5 ms steps
        def bit(s,t):   # a piece of it, the way the page plays it
            y=x[max(0,int(s*16)):int(t*16)].copy(); k=min(160,len(y)//3); q=min(480,len(y)//3)
            if len(y)<800: return []
            y[:k]*=np.linspace(0,1,k); y[-q:]*=np.linspace(1,0,q); return self.hear(np.concatenate([np.zeros(1200),y,np.zeros(1200)]))[0]
        for i in range(len(seg)-1):
            lo+=len(X[i]); u,v=sp[lo-1],sp[lo]
            if u is None or v is None or S[i][-1] is None or S[i+1][0] is None: continue
            te=u[1]*20-88; tn=v[0]*20-88; b,e0,s0,f0=(1000*parts[i][0],1000*parts[i][1],1000*parts[i+1][0],1000*parts[i+1][1])
            if cut[i] and max(e0-tn,te-s0)<=10: continue   # (there's a real stop, and it's between the two)
            t=np.arange(max(0,te-10),max(tn,te)+15,5).astype(int); t=t[t//5<len(e)]
            if not len(t): continue
            z=int(t[int(np.argmin(e[t//5]+.05*np.abs(t-(tn-40))))]); T,H=X[i][-5:],X[i+1][:5]
            if abs(z-e0)<=12 and abs(z-s0)<=12: continue
            old=(edge(T,bit(max(b,e0-1500),e0),1),edge(H,bit(s0,min(f0,s0+1500)),0)); new=(edge(T,bit(max(b,z-1500),z),1),edge(H,bit(z,min(f0,z+1500)),0))
            if sum(old)-sum(new)<.25 or new[0]>old[0]+.15 or new[1]>old[1]+.15: continue
            k=z//5; m=max(0,k-4)+int(np.argmin(e[max(0,k-4):k+5])); g=0; n+=1
            if e[m]-top<=-31:   # is it silent there?
                p=q=m
                while p>0 and e[p-1]<top-30: p-=1
                while q+1<len(e) and e[q+1]<top-30: q+=1
                g=(q-p+1)*.005
            if g>=.018: parts[i][1:4]=[p*.005+min(.07,g*.5),g,float(e[m]-top)]; parts[i+1][0]=q*.005-min(.05,g*.5); cut[i]=1
            else: parts[i][1:4]=[z/1000,0.,0.]; parts[i+1][0]=z/1000; cut[i]=0
        return n
