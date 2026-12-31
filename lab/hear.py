# Did he say the name right? Writes down the sounds he makes (not the words) and compares them with how the name should sound: the way it's written in
# phrases.py, or else the way the dictionary has it. A name that's in neither can't be checked (nobody can tell from the spelling), so that one passes.
import re,json,numpy as np
M='facebook/wav2vec2-lv-60-espeak-cv-ft'
# the sounds as the listener writes them -> the way they're written in phrases.py
IPA=dict(x.split('=') for x in '''iː=IY|i=IY|ɪ=IH|ᵻ=IH|eɪ=EY|e=EY|eː=EY|ɛ=EH|æ=AE|a=AA|aː=AA|ɑː=AA|ɑ=AA|ɒ=AA|ɔː=AO|ɔ=AO|oʊ=OW|o=OW|oː=OW|ʊ=UH|uː=UW|u=UW|y=UW|ʌ=AH|ə=AH|ɐ=AH|ɚ=ER|ɜː=ER|əɜ=ER|aɪ=AY|aʊ=AW|ɔɪ=OY|oɪ=OY|oːɹ=AO R|ɔːɹ=AO R|ɑːɹ=AA R|ɛɹ=EH R|ɪɹ=IH R|ʊɹ=UH R|aɪɚ=AY ER|aɪə=AY AH|iə=IY AH|əl=AH L|n̩=AH N|ɾ=T|ɡ=G|b=B|d=D|f=F|h=HH|k=K|l=L|m=M|n=N|ŋ=NG|p=P|ɹ=R|r=R|s=S|ʃ=SH|t=T|θ=TH|ð=DH|v=V|w=W|j=Y|z=Z|ʒ=ZH|tʃ=CH|dʒ=JH|x=K|ɲ=N|ts=T S|i5=IY|ai5=AY|ə5=AH|ɑ5=AA|ou5=OW'''.split('|'))
V={'IY':(0,0),'IH':(1,.7),'EY':(1.2,0),'EH':(2,.7),'AE':(3,.6),'AA':(3.2,2.2),'AO':(2.3,2.8),'OW':(1.4,2.9),'UH':(1,2.3),'UW':(0,2.8),'AH':(2,1.7),'ER':(1.6,1.6),'AY':(3,1.4),'AW':(3,2.1),'OY':(1.8,2.6)}; DI={'EY','AY','AW','OY','OW'}   # where each vowel is in the mouth
K={c:(p,m,v) for c,p,m,v in [('P',0,0,0),('B',0,0,1),('F',.6,1,0),('V',.6,1,1),('TH',1.3,1,0),('DH',1.3,1,1),('T',2,0,0),('D',2,0,1),('S',2,1,0),('Z',2,1,1),('SH',3,1,0),('ZH',3,1,1),('CH',3,.5,0),('JH',3,.5,1),('K',5,0,0),('G',5,0,1),('M',0,2.5,1),('N',2,2.5,1),('NG',5,2.5,1),('L',2,4,1),('R',3,4.4,1),('W',0,4.8,1),('Y',4,4.8,1),('HH',6,1.4,0)]}   # and each consonant: where, how, with or without the voice
def cost(a,b):
    if a==b: return 0
    if a in V and b in V:
        (x,y),(u,w)=V[a],V[b]; d=((x-u)**2+(y-w)**2)**.5*.34+(.18 if (a in DI)!=(b in DI) else 0)
        if 'AH' in(a,b) and {a,b}&{'IH','EH','UH','AA','AE','ER','AO'}: d=min(d,.3)
        return .12 if {a,b}=={'AA','AO'} else min(1,d)
    if a in K and b in K: (p,m,v),(q,n,u)=K[a],K[b]; return min(1,.22*abs(p-q)+.3*abs(m-n)+.25*abs(v-u))
    return .25 if {a,b}<={'ER','R'} else 1
gap=lambda x:.35 if x in('AH','HH') else .55 if x in('R','T','D','IH','Y') else .8
def fit(ref,hyp):
    """how far the best place for the name in what was heard is from the name (0: exactly like it), and what was heard there"""
    n,m=len(ref),len(hyp); D=[[0]*(m+1) for _ in range(n+1)]; B=[list(range(m+1))]+[[0]*(m+1) for _ in range(n)]
    for i in range(1,n+1):
        r=ref[i-1]; lost=.1 if r=='R' and i>1 and ref[i-2] in('IH','EH','IY','ER','UH') else gap(r)   # (this listener hardly ever writes the r in "Pierce" or "Blair")
        D[i][0]=D[i-1][0]+lost
        for j in range(1,m+1): D[i][j],B[i][j]=min((D[i-1][j-1]+(.15 if (r,hyp[j-1])==('EH','EY') and i<n and ref[i]=='R' else cost(r,hyp[j-1])),B[i-1][j-1]),(D[i-1][j]+lost,B[i-1][j]),(D[i][j-1]+(.1 if r=='ER' and hyp[j-1]=='R' else gap(hyp[j-1])),B[i][j-1]))
    j=min(range(m+1),key=lambda j:D[n][j]); return D[n][j]/max(1,n),hyp[B[n][j]:j]
_C=None
def sounds(name,team=''):
    """every right way to say it, or None if that isn't known"""
    global _C
    from phrases import spoken
    s=spoken(name,team); m=re.match(r'\{(.*)\}$',s); bare=lambda L:[re.sub(r'\d','',x) for x in L]
    if m: return [bare(m[1].split())]
    if _C is None:
        try: import cmudict; _C=cmudict.dict()
        except Exception: _C={}
    out=[[]]
    for w in re.findall(r"[A-Za-z'’]+",s):
        w=w.lower().replace('’',"'"); v=_C.get(w) or _C.get(w.replace("'",''))
        if not v: return None
        out=[a+bare(b) for a in out for b in v][:16]
    return out
class Ear:
    def __init__(self,where=None):
        import torch; from huggingface_hub import hf_hub_download; from transformers import Wav2Vec2ForCTC
        self.t=torch; w=dict(local_dir=where) if where else {}; self.v={i:s for s,i in json.load(open(hf_hub_download(M,'vocab.json',**w))).items()}
        if where: [hf_hub_download(M,f,**w) for f in('config.json','pytorch_model.bin')]
        self.m=Wav2Vec2ForCTC.from_pretrained(where or M).eval()
    def hear(self,x):   # x: 16 kHz
        t=self.t; x=np.pad(np.asarray(x,np.float32),(1600,1600)); x=(x-x.mean())/(x.std()+1e-7)
        with t.no_grad(): k=self.m(t.from_numpy(x.astype(np.float32))[None]).logits[0].argmax(-1).tolist()
        o=[]; last=-1
        for c in k:
            if c!=last and self.v[c][0]!='<': p=self.v[c]; o+=IPA.get(p,IPA.get(re.sub('[ːˈˌ̩̃]','',p),'')).split()
            last=c
        return o
    def names(self,a,sr,seg,parts,team,own):
        """for each sentence of a call: None (no name in it, or it can't be checked) or how far off the name is"""
        import scipy.signal as ss; from phrases import nz,last; R=[]
        for (k,w),p in zip(seg,parts):
            q=k.split('|'); n=own.get(q[1]) if len(q)>1 else None; r=sounds(n,team) if n and p[0] is not None and p[1] is not None else None
            if not r: R.append(None); continue
            x=a[max(0,int((p[0]-.03)*sr)):int((p[1]+.08)*sr)]; y=self.hear(ss.resample_poly(x,16000,sr) if sr!=16000 else x); R.append(round(min(fit(z,y)[0] for z in r),2))
        return R
