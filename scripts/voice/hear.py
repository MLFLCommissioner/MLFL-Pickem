# Did he say the name right? Writes down the sounds he makes (not the words) and compares them with how he was told to say the name (phrases.py), or, for a name
# he reads by himself, with how he says it right most of the time (ears.json). A name that's in neither passes: nobody has looked up how it's said.
import re,json,os,numpy as np
M='facebook/wav2vec2-lv-60-espeak-cv-ft'
# the sounds as the listener writes them -> the way they're written in phrases.py
IPA=dict(x.split('=') for x in '''iː=IY|i=IY|ɪ=IH|ᵻ=IH|eɪ=EY|e=EY|eː=EY|ɛ=EH|æ=AE|a=AA|aː=AA|ɑː=AA|ɑ=AA|ɒ=AA|ɔː=AO|ɔ=AO|oʊ=OW|o=OW|oː=OW|ʊ=UH|uː=UW|u=UW|y=UW|ʌ=AH|ə=AH|ɐ=AH|ɚ=ER|ɜː=ER|əɜ=ER|aɪ=AY|aʊ=AW|ɔɪ=OY|oɪ=OY|oːɹ=AO R|ɔːɹ=AO R|ɑːɹ=AA R|ɛɹ=EH R|ɪɹ=IH R|ʊɹ=UH R|aɪɚ=AY ER|aɪə=AY AH|iə=IY AH|əl=AH L|n̩=AH N|ɾ=T|ɡ=G|b=B|d=D|f=F|h=HH|k=K|l=L|m=M|n=N|ŋ=NG|p=P|ɹ=R|r=R|s=S|ʃ=SH|t=T|θ=TH|ð=DH|v=V|w=W|j=Y|z=Z|ʒ=ZH|tʃ=CH|dʒ=JH|x=K|ɲ=N|ts=T S|i5=IY|ai5=AY|ə5=AH|ɑ5=AA|ou5=OW'''.split('|'))
V={'IY':(0,0),'IH':(1,.7),'EY':(1.2,0),'EH':(2,.7),'AE':(3,.6),'AA':(3.2,2.2),'AO':(2.3,2.8),'OW':(1.4,2.9),'UH':(1,2.3),'UW':(0,2.8),'AH':(2,1.7),'ER':(1.6,1.6),'AY':(3,1.4),'AW':(3,2.1),'OY':(1.8,2.6)}; DI={'EY','AY','AW','OY','OW'}   # where each vowel is in the mouth
K={c:(p,m,v) for c,p,m,v in [('P',0,0,0),('B',0,0,1),('F',.6,1,0),('V',.6,1,1),('TH',1.3,1,0),('DH',1.3,1,1),('T',2,0,0),('D',2,0,1),('S',2,1,0),('Z',2,1,1),('SH',3,1,0),('ZH',3,1,1),('CH',3,.5,0),('JH',3,.5,1),('K',5,0,0),('G',5,0,1),('M',0,2.5,1),('N',2,2.5,1),('NG',5,2.5,1),('L',2,4,1),('R',3,4.4,1),('W',0,4.8,1),('Y',4,4.8,1),('HH',6,1.4,0)]}   # and each consonant: where, how, with or without the voice
SAME={tuple(x.split()) for x in 'AA AO|AO AA|AO ER|AH ER|AW AE|AW AA|IY IH|OW AO|OY OW|OY AO|UH AH|UH OW|UH AO|UH UW|UH ER|UW OW|UW UH|ER AH|ER AO|K CH|T CH|D JH|B V|V B|M DH|N DH|N D|B P|P B|D T|T D|G K|K G|Z S|S Z|P F|D DH|JH ZH|JH CH|SH CH|T TH|TH F|V DH|V F|F V'.split('|')}   # (told, heard) what this listener mixes up all the time: not his mistakes
def cost(a,b):
    if a==b: return 0
    if (a,b) in SAME: return .1
    if a in V and b in V: (x,y),(u,w)=V[a],V[b]; return min(1,((x-u)**2+(y-w)**2)**.5*.34+(.18 if (a in DI)!=(b in DI) else 0))
    if a in K and b in K: (p,m,v),(q,n,u)=K[a],K[b]; return min(1,.22*abs(p-q)+.3*abs(m-n)+.25*abs(v-u))
    return .25 if {a,b}<={'ER','R'} else 1
gap=lambda x:.35 if x in('AH','HH') else .5 if x in('R','T','D','IH','Y') else .8
def off(ref,h):
    """how far what's heard is from the name (0: just like it; over .3: another vowel where the weight is, a j for a g, or something worse).   ref: "SH AH1 K" """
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
        if o==0: w=max(w,c(i,h[j-1])*(1 if f[i-1][-1]=='1' else .6)); i-=1; j-=1
        elif o==1: w=max(w,lost(i)*(.8 if f[i-1][-1]=='1' else .2 if i==n or i==1 else .4)); i-=1
        else: w=max(w,more(i,h[j-1])*.4); j-=1
    return round(max(t/(n+1),w),2)
class Ear:
    def __init__(self):
        import torch; from huggingface_hub import hf_hub_download; from transformers import Wav2Vec2ForCTC
        self.t=torch; self.v={i:x for x,i in json.load(open(hf_hub_download(M,'vocab.json'))).items()}; self.m=Wav2Vec2ForCTC.from_pretrained(M).eval()
    def hear(self,x):   # x: 16 kHz
        t=self.t; x=np.pad(np.asarray(x,np.float32),(1600,1600)); x=(x-x.mean())/(x.std()+1e-7); o=[]; last=-1
        with t.no_grad(): k=self.m(t.from_numpy(x.astype(np.float32))[None]).logits[0].argmax(-1).tolist()
        for c in k:
            if c!=last and self.v[c][0]!='<': p=self.v[c]; o+=IPA.get(p,IPA.get(re.sub('[ːˈˌ̩̃]','',p),'')).split()
            last=c
        return o
    def names(self,a,sr,seg,parts):
        """for each sentence of a call: how far off the name in it is, or None (no name in it, or one that can't be checked)"""
        import scipy.signal as ss; R=[]; S=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'ears.json')))
        for (k,w),p in zip(seg,parts):
            N=re.findall(r'\{([^}]*)\}',w) or [S[n] for n in k.split('|')[1:2] if n in S]
            if not N or p[0] is None or p[1] is None: R.append(None); continue
            x=a[max(0,int((p[0]-.03)*sr)):int((p[1]+.08)*sr)]; h=self.hear(ss.resample_poly(x,16000,sr)); R.append(max(off(n,h) for n in N))
        return R
