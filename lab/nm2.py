# Does the small voice say every player's name right? Each name is said in a call and read back by its sounds; the ones it gets wrong are tried spelled other ways.
import re,json,time,os,numpy as np,torch,ptts
from huggingface_hub import hf_hub_download
from names import SAY
V=set('AA AE AH AO AW AY EH ER EY IH IY OW OY UH UW'.split())
I=[('əl','AH L'),('n̩','AH N'),('ɑːɹ','AA R'),('oːɹ','AO R'),('ɔːɹ','AO R'),('ɛɹ','EH R'),('ɪɹ','IH R'),('ʊɹ','UH R'),('iə','IY AH'),('aɪə','AY AH'),('aɪɚ','AY ER'),('eɪ','EY'),('oʊ','OW'),('ɔɪ','OY'),('aɪ','AY'),('aʊ','AW'),('tʃ','CH'),('dʒ','JH'),('ɑː','AA'),('ɔː','AO'),('iː','IY'),('uː','UW'),('ɜː','ER'),('oː','OW'),('æ','AE'),('ɑ','AA'),('ɒ','AA'),('ɔ','AO'),('ʌ','AH'),('ə','AH'),('ɐ','AH'),('ɚ','ER'),('ɛ','EH'),('e','EH'),('a','AA'),('o','OW'),('ɪ','IH'),('ᵻ','IH'),('i','IY'),('ʊ','UH'),('u','UW'),('y','UW'),('ð','DH'),('θ','TH'),('ʃ','SH'),('ʒ','ZH'),('ŋ','NG'),('ɹ','R'),('r','R'),('ɾ','T'),('ɡ','G'),('g','G'),('j','Y'),('x','K'),('ʔ',''),('b','B'),('d','D'),('f','F'),('h','HH'),('k','K'),('l','L'),('ɫ','L'),('ɬ','L'),('m','M'),('n','N'),('ɲ','N Y'),('p','P'),('s','S'),('t','T'),('v','V'),('w','W'),('z','Z')]; M=dict(I)
def arp(toks):
    o=[]
    for t in toks:
        t=t.replace('ˈ','').replace('ˌ','')
        if t in M: o+=M[t].split(); continue
        i=0
        while i<len(t):
            for k,v in I:
                if t.startswith(k,i): o+=v.split(); i+=len(k); break
            else: i+=1
    return o
NEAR={}
def near(c,*s):
    for x in s:
        a,b=x.split('-'); NEAR[a,b]=NEAR[b,a]=c
near(.15,'AA-AO','T-D','AH-IH'); near(.25,'IY-IH','UW-UH','S-Z','AH-UH','AH-EH','EH-IH','ER-R','OW-AO','AH-ER'); near(.4,'EY-EH','AE-EH','AH-AA','AH-AE','AH-OW','AH-UW','AH-IY','AY-IH','N-NG','K-G','P-B','F-V','SH-ZH','CH-JH','CH-T','JH-D','TH-DH','TH-T','DH-D','OW-AA','OW-UH','OW-UW','AA-AE','AW-OW','AW-AA','UH-IH','SH-CH','ZH-JH','L-W','AY-AA','EY-IY','EY-AE','EY-IH'); 
def sub(a,b): return 0 if a==b else NEAR.get((a,b),.9 if (a in V)==(b in V) else 1.4)
def gap(a): return .45 if a in ('AH','HH') else .6 if a in ('T','D','R','L','Y','W') else .9
PRE='HH AE N D AO F T UW'.split(); POST='AH P DH AH M IH D AH L'.split()
def score(want,got):   # the name's part of the sentence: how far off, and what was heard there
    A=PRE+want+POST; n,m=len(A),len(got); D=np.zeros((n+1,m+1)); 
    for i in range(1,n+1): D[i,0]=D[i-1,0]+gap(A[i-1])
    for j in range(1,m+1): D[0,j]=D[0,j-1]+gap(got[j-1])
    for i in range(1,n+1):
        for j in range(1,m+1): D[i,j]=min(D[i-1,j-1]+sub(A[i-1],got[j-1]),D[i-1,j]+gap(A[i-1]),D[i,j-1]+gap(got[j-1]))
    i,j=n,m; S=[];c=0;a,b=len(PRE),len(PRE)+len(want)
    while i or j:
        inn=a<i<=b or (a<i+.5<=b)
        if i and j and abs(D[i,j]-D[i-1,j-1]-sub(A[i-1],got[j-1]))<1e-9:
            if a<i<=b: c+=sub(A[i-1],got[j-1]); S.append(got[j-1])
            i-=1;j-=1
        elif i and abs(D[i,j]-D[i-1,j]-gap(A[i-1]))<1e-9:
            if a<i<=b: c+=gap(A[i-1])
            i-=1
        else:
            if a<=i<b or i==b: c+=gap(got[j-1])*(1 if a<=i<b else .5); S.append(got[j-1])
            j-=1
    return c/max(3,len(want)),S[::-1]
ON=set('B R|B L|K R|K L|D R|F R|F L|G R|G L|P R|P L|S K|S L|S M|S N|S P|S T|S W|T R|SH R|TH R|K W|T W|D W|S T R|S K R|S P R|B Y|F Y|K Y|M Y|N Y|HH Y|V Y|P Y'.split('|'))
def syl(p):
    q=[re.sub(r'\d','',x) for x in p]; v=[i for i,x in enumerate(q) if x in V]; c=[0]
    for a,b in zip(v,v[1:]):
        k=b-a-1; s=a+1
        if k>1:
            s=b-1
            while s-1>a+0 and ' '.join(q[s-1:b]) in ON: s-=1
            if s==a+1 and k>1 and q[a] in ('AE','EH','IH','AH','UH'): s=a+2
        c.append(s)
    return [p[a:b] for a,b in zip(c,c[1:]+[len(p)])]
C={'CH':'ch','DH':'th','HH':'h','JH':'j','NG':'ng','SH':'sh','TH':'th','ZH':'zh','Y':'y','K':'k','S':'s'}
def spell(s,ah):
    o='';
    for i,x in enumerate(s):
        b=re.sub(r'\d','',x); st=x[-1:] in '12'; shut=i<len(s)-1
        if b not in V: o+=C.get(b,b.lower()); continue
        first=i==0
        o+={'AA':'o' if shut and re.sub(r'\d','',s[i+1]) not in ('R',) else 'ah' if not shut else 'a','AE':'a','AH':(ah if not shut else 'u' if st else ah[:1]),'AO':'aw' if not(shut and s[i+1]=='R') else 'o','AW':'ow','AY':'eye' if first and not shut else 'i' if shut and False else 'y' if not first else 'i','EH':'e' if shut else 'eh','ER':'er','EY':'ay','IH':'i' if shut else 'ih','IY':'ee','OW':'oh' if not shut else 'oh','OY':'oy','UH':'oo','UW':'oo'}[b]
    return o
def ways(n,p):
    S=syl(p); W=[]
    for ah in ('uh','a'):
        P=[spell(s,ah) for s in S]; W+= [''.join(P).capitalize(),'-'.join(P).capitalize()]
    return [w for i,w in enumerate(W) if w not in W[:i] and w.lower()!=n.lower()]
def ready():
    global heard; T0=time.time()
    os.makedirs('pt/voices',exist_ok=True); import shutil
    for f in ('config.json','tokenizer.json','model.q8.gguf'): shutil.copy(hf_hub_download('gradium/phonon-31m-en',f),'pt/'+f)
    ptts.set_num_threads(os.cpu_count()); T=ptts.TTS('pt',lang='en',quant='q8'); T.add_voice('r',hf_hub_download('gradium/phonon-voices','voices/_6Aslh2DxfmnRLmP.safetensors')); T.set_conditions({'duration_delta':.4})
    from transformers import Wav2Vec2ForCTC,Wav2Vec2FeatureExtractor; import scipy.signal as ss
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); W='facebook/wav2vec2-lv-60-espeak-cv-ft'; F=Wav2Vec2FeatureExtractor.from_pretrained(W); N=Wav2Vec2ForCTC.from_pretrained(W).eval(); vo=json.load(open(hf_hub_download(W,'vocab.json'))); inv={b:a for a,b in vo.items()}
    print('ready',round(time.time()-T0),flush=True); 
    def heard(t,seed):
        a=np.asarray(T.synth('Handoff to %s, up the middle.'%t,voice='r',temperature=.4,seed=seed),np.float32); x=ss.resample_poly(a,2,3).astype(np.float32); g=N(F(x,sampling_rate=16000,return_tensors='pt').input_values).logits[0].argmax(-1).tolist(); o=[];p=None
        for c in g:
            if c!=p and inv[c] not in ('<pad>','<s>','</s>','<unk>','|'): o.append(inv[c])
            p=c
        return arp(o),len(a)/24000
    return heard
def go(run,v):
    k,n=map(int,v.split('of')); L=[x for i,x in enumerate(json.load(open('lab/lastnames.json'))) if i%n==k-1]; T0=time.time()
    heard=ready(); import cmudict; CD=cmudict.dict(); R={}
    for i,nm in enumerate(L):
        base=nm.replace('St. ','Saint '); w=SAY.get(nm); src='guide' if w else ''
        if not w:
            ps=[CD.get(q.lower()) for q in re.split(r'[ -]',base)]
            if all(ps): w=' '.join(' '.join(q[0]) for q in ps); src='dict'; alt=[' '.join(x) for x in ps[0]] if len(ps)==1 else [w]
        if not w: h,_=heard(base,1); R[nm]={'src':'','got':' '.join(h)}; continue
        alts=alt if src=='dict' else [w]; best=None; tr={}
        def rate(t):
            c=0;S=[];d=0
            for s in (1,2):
                h,l=heard(t,s); z=min((score([re.sub(r'\d','',x) for x in a.split()],h) for a in alts),key=lambda q:q[0]); c+=z[0]/2; S.append(' '.join(z[1])); d+=l/2
            tr[t]=[round(c,3),S,round(d,2)]; return c
        c0=rate(base)
        if c0>(.1 if src=='guide' else .22):
            for t in ways(nm,w.split()): rate(t)
        b=min(tr,key=lambda t:tr[t][0]+(.05 if t!=base else 0)+(.02 if '-' in t and '-' not in nm else 0)+max(0,tr[t][2]/tr[base][2]-1.15)*.5); R[nm]={'src':src,'want':w,'best':b,'tr':tr}
        if i%20==0: print(i,len(L),nm,b,tr[b],round(time.time()-T0),flush=True)
        json.dump(R,open('out/nm2-%s.json'%v,'w'),ensure_ascii=False)
    json.dump(R,open('out/nm2-%s.json'%v,'w'),ensure_ascii=False); print('done',len(R),round(time.time()-T0))

def settle(J,v):
    heard=ready(); R={}
    for nm,(w,C) in J.items():
        want=[re.sub(r'\d','',x) for x in w.split()]; tr={}
        for t in C:
            Z=[]
            for s in (1,2,3):
                h,l=heard(t,s*11); c,g=score(want,h); Z.append((round(c,3),' '.join(g),l))
            tr[t]=[round(sum(z[0] for z in Z)/3,3),[z[1] for z in Z],round(sum(z[2] for z in Z)/3,2)]
        R[nm]={'want':w,'tr':tr}; print(nm,w,{t:tr[t][:2] for t in tr},flush=True); json.dump(R,open('out/nm3-%s.json'%v,'w'),ensure_ascii=False)
