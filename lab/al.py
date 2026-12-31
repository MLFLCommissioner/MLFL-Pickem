# Where does each sentence of a call really end? Lines the sounds he should make up with what's heard (20 ms steps), then looks for the quietest spot between the last sound of
# one sentence and the first of the next. Both ways of cutting it are played like the site does and listened to: is a sound missing, or is there one too many?   al.py <site> <list> <out> <shard> <of>
import json,sys,subprocess,time,re,numpy as np,torch
from huggingface_hub import hf_hub_download
from transformers import Wav2Vec2ForCTC
site,lst,out,sh,of=sys.argv[1],sys.argv[2],sys.argv[3],int(sys.argv[4]),int(sys.argv[5]); sys.path.insert(0,'lab'); from hear import IPA,V as VOW,cost,gap
M='facebook/wav2vec2-lv-60-espeak-cv-ft'; J=json.load(open(lst)); torch.set_grad_enabled(False); torch.set_num_threads(4); t0=time.time()
VC={i:s for s,i in json.load(open(hf_hub_download(M,'vocab.json'))).items()}; m=Wav2Vec2ForCTC.from_pretrained(M).eval(); PH=sorted({x for v in IPA.values() for x in v.split()}); IX={p:i+1 for i,p in enumerate(PH)}
CL=np.zeros((len(VC),len(PH)+1),np.float32)
for i,s in VC.items():
    if s=='<pad>': CL[i,0]=1; continue
    v=IPA.get(s,IPA.get(re.sub('[ːˈˌ̩̃]','',s),''))
    if v: v=v.split(); CL[i,IX['L' if v==['AH','L'] else v[0]]]=1
CLt=torch.from_numpy(CL)
def feel(x):   # posteriors per 20 ms: nothing / each sound
    x=np.pad(x,(1600,1600)); x=(x-x.mean())/(x.std()+1e-7); return torch.softmax(m(torch.from_numpy(x.astype(np.float32))[None]).logits[0],-1)
def words(P):   # the sounds that are heard, in order
    o=[]; last=-1
    for c in P.argmax(-1).tolist():
        if c!=last and VC[c][0]!='<': o+=IPA.get(VC[c],IPA.get(re.sub('[ːˈˌ̩̃]','',VC[c]),'')).split()
        last=c
    return o
def seq(W):   # the sounds of a sentence, the way the listener writes them: no r after a vowel, "le" as one
    o=[p for w in W for p in w if p!='?']; r=[]
    for i,p in enumerate(o):
        n=o[i+1] if i+1<len(o) else ''
        if p=='R' and i and o[i-1] in VOW and n not in VOW: continue
        if p=='AH' and n=='L' and i and (i+2>=len(o) or o[i+2] not in VOW): continue
        r.append(p)
    return r
def line(LP,T):   # the best path: which frames belong to which sound
    L=len(T); S=2*L+1; lab=np.zeros(S,int); lab[1::2]=T; F=len(LP); D=np.full(S,-1e9); D[0]=LP[0,0]; D[1]=LP[0,lab[1]]; B=np.zeros((F,S),np.int8); same=np.zeros(S,bool); same[3::2]=np.array(T[1:])==np.array(T[:-1]) if L>1 else False; odd=np.arange(S)%2==1
    for f in range(1,F):
        a=D; b=np.concatenate([[-1e9],D[:-1]]); c=np.concatenate([[-1e9,-1e9],D[:-2]]); c=np.where(odd&~same,c,-1e9); X=np.stack([a,b,c]); k=X.argmax(0); D=X[k,np.arange(S)]+LP[f,lab]; B[f]=k
    s=S-1 if D[S-1]>D[S-2] else S-2; tot=D[s]; A=np.zeros(F,int)
    for f in range(F-1,-1,-1): A[f]=s; s-=int(B[f,s])
    return tot,A
def spans(A,L):
    o=[None]*L
    for f,s in enumerate(A):
        if s%2: i=s//2; o[i]=(o[i][0],f) if o[i] else (f,f)
    return o
def anch(ref,hyp,end):   # the edge of a sentence: how far is what's heard there from what should be there (something extra counts too)
    if not ref: return 0.
    if end: ref,hyp=ref[::-1],hyp[::-1]
    n,k=len(ref),min(len(hyp),len(ref)+5); D=np.zeros((n+1,k+1)); D[0,1:]=np.cumsum([gap(h) for h in hyp[:k]]); D[1:,0]=np.cumsum([gap(r) for r in ref])
    for i in range(1,n+1):
        for j in range(1,k+1): D[i,j]=min(D[i-1,j-1]+cost(ref[i-1],hyp[j-1]),D[i-1,j]+gap(ref[i-1]),D[i,j-1]+gap(hyp[j-1]))
    return float(D[n].min())
AFTER={'to','by','for','and'}; B={}; R=[]; Q=[i for i in range(len(J)) if i%of==sh]; done=0
print(len(Q),'calls',flush=True)
for qi in Q:
    f,off,ln,S=J[qi]; b=B.setdefault(f,open(site+'/av/'+f,'rb').read())[off:off+ln]; a=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-f','mp3','-i','pipe:0','-ar','16000','-ac','1','-f','f32le','-'],input=b,capture_output=True).stdout,'<f4')[736:]   # (the small sound file starts 46 ms late; the lists count from where the sound really starts, and so does the page)
    if len(a)<4000 or len(S)<2: continue
    P=feel(a); LP=torch.log(P@CLt+1e-6).numpy(); X=[]   # X: the sounds of each sentence
    pos=[len(s[0]) for s in S]; base=[]
    for s in S:
        W,nm=s[0],s[1]
        if nm is None: base.append([seq(W)]); continue
        base.append([seq(W[:k]+[nm]+W[k:]) for k in range(len(W)+1)])
    pick=[len(b)-1 for b in base]; full=lambda pk:[IX[p] for i,b in enumerate(base) for p in b[pk[i]]]
    try:
        for i,bb in enumerate(base):
            if len(bb)>1:   # where in the sentence is the name? the place that fits best
                sc=[]
                for k in range(len(bb)): pk=pick[:]; pk[i]=k; sc.append(line(LP,full(pk))[0])
                pick[i]=int(np.argmax(sc))
        X=[b[k] for b,k in zip(base,pick)]
        if any(not x for x in X): continue
        T=full(pick); tot,A=line(LP,T); sp=spans(A,len(T))
    except Exception as e: print('!!',f,off,repr(e)[:100],flush=True); continue
    n=160; e2=np.convolve(a*a,np.ones(n)/n,'same'); E=10*np.log10(e2[::80]+1e-9)   # 5 ms steps
    lo=0
    for i in range(len(S)-1):
        lo+=len(X[i]); u,v=sp[lo-1],sp[lo]
        if u is None or v is None: continue
        te=u[1]*20-100+12; tn=v[0]*20-100+12; e0,s0,cl,gp=S[i][3],S[i+1][2],S[i][4],S[i][5]
        # the quietest spot between the two, rather close to where the next one starts
        t=np.arange(max(0,te-10),max(tn+15,te+15),5); t=t[(t//5)<len(E)]
        if not len(t): continue
        c=E[(t//5).astype(int)]+.05*np.abs(t-(tn-40)); bnew=int(t[int(np.argmin(c))]); far=max(e0-tn,te-s0,0)   # how far the cut is on the wrong side of a sound
        if not(cl==0 or far>10): continue
        def cut(s,e):
            y=a[max(0,int(s*16)):int(e*16)].copy(); k=min(160,len(y)//3); r=min(480,len(y)//3)
            if len(y)<800: return []
            y[:k]*=np.linspace(0,1,k); y[-r:]*=np.linspace(1,0,r); return words(feel(np.concatenate([np.zeros(1200,np.float32),y,np.zeros(1200,np.float32)])))
        tail=X[i][-5:]; head=X[i+1][:5]; o1=cut(max(S[i][2],e0-1500),e0); o2=cut(s0,min(S[i+1][3],s0+1500)); old=(anch(tail,o1,1),anch(head,o2,0)); row=[f,off,i,cl,gp,e0,s0,te,tn,bnew,round(old[0],2),round(old[1],2)]
        if abs(bnew-e0)>12 or abs(bnew-s0)>12: n1=cut(max(S[i][2],bnew-1500),bnew); n2=cut(bnew,min(S[i+1][3],bnew+1500)); new=(anch(tail,n1,1),anch(head,n2,0)); row+=[round(new[0],2),round(new[1],2),' '.join(tail),' '.join(head),' '.join(o1[-7:]),' '.join(o2[:7]),' '.join(n1[-7:]),' '.join(n2[:7])]
        else: row+=[None,None,' '.join(tail),' '.join(head),' '.join(o1[-7:]),' '.join(o2[:7]),'','']
        R.append(row)
    done+=1
    if done%200==0: print(done,'%.0f s'%(time.time()-t0),len(R),flush=True); json.dump(R,open(out,'w'),separators=(',',':'))
json.dump(R,open(out,'w'),separators=(',',':')); print('done %.0f s'%(time.time()-t0),len(R))
