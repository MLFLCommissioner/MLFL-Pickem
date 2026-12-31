# Listens to every name the announcer says and writes down the sounds it hears (not the words): so a name that's said wrong stands out.   nc.py <site folder> <list> <out> <shard> <of>
import json,sys,subprocess,time,numpy as np,torch
from huggingface_hub import hf_hub_download
from transformers import Wav2Vec2ForCTC
site,lst,out,sh,of=sys.argv[1],sys.argv[2],sys.argv[3],int(sys.argv[4]),int(sys.argv[5]); M='facebook/wav2vec2-lv-60-espeak-cv-ft'; J=json.load(open(lst)); torch.set_grad_enabled(False); torch.set_num_threads(4)
V={i:s for s,i in json.load(open(hf_hub_download(M,'vocab.json'))).items()}; m=Wav2Vec2ForCTC.from_pretrained(M).eval(); t0=time.time(); B={}
def sound(x):
    b=B.setdefault(x[3],open(site+'/av/'+x[3],'rb').read())[x[4]:x[4]+x[5]]; a=np.frombuffer(subprocess.run(['ffmpeg','-v','error','-f','mp3','-i','pipe:0','-ar','16000','-ac','1','-f','f32le','-'],input=b,capture_output=True).stdout,'<f4'); a=a[max(0,int((x[6]-20)*16)):int((x[7]+60)*16)] if x[0]=='w' else a
    return np.pad(a,(1600,1600))
Q=[i for i in range(len(J)) if i%of==sh]; W=[]
for i in Q: W.append((i,sound(J[i])))
print(len(W),'pieces, %.0f s'%(time.time()-t0),flush=True); W.sort(key=lambda w:len(w[1])); R={}
for a in range(0,len(W),8):
    g=W[a:a+8]; n=max(len(x) for _,x in g); X=np.zeros((len(g),n),np.float32); A=np.zeros((len(g),n),np.int64)
    for q,(i,x) in enumerate(g): X[q,:len(x)]=(x-x.mean())/(x.std()+1e-7); A[q,:len(x)]=1
    P=torch.softmax(m(torch.from_numpy(X),attention_mask=torch.from_numpy(A)).logits,-1); L=m._get_feat_extract_output_lengths(torch.from_numpy(A.sum(1)))
    for q,(i,x) in enumerate(g):
        p=P[q,:int(L[q])]; v,k=p.max(-1); s=[]; last=-1
        for f,(c,w) in enumerate(zip(k.tolist(),v.tolist())):
            if c!=last and V[c][0]!='<': s.append([V[c],round(w,2),f*20])
            elif c==last and s and V[c][0]!='<': s[-1][1]=max(s[-1][1],round(w,2))
            last=c
        R[i]=s
    if a%400==0: print(a,'%.0f s'%(time.time()-t0),flush=True)
json.dump(R,open(out,'w'),ensure_ascii=False,separators=(',',':')); print('done %.0f s'%(time.time()-t0))
