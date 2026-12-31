# Says each corrected name in two sentences, in the announcer's voice, and writes down the sounds that come out (like nc.py).   nc_say.py <site> <names.json> <out> <shard> <of>
import json,sys,time,zlib,os,numpy as np,torch,scipy.signal as ss
site,lst,out,sh,of=sys.argv[1],sys.argv[2],sys.argv[3],int(sys.argv[4]),int(sys.argv[5]); H=site+'/scripts/voice'; sys.path.insert(0,H)
from say import load,P0
from huggingface_hub import hf_hub_download
from transformers import Wav2Vec2ForCTC
torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); t0=time.time(); J=json.load(open(lst)); Q=[(i,n,p,k) for i,(n,p) in enumerate(J) for k in range(2)][sh::of]
m=load(); M=m.tts_model; sr=M.sample_rate; PC=M.build_prompt_cache(prompt_text=P0,prompt_wav_path=H+'/say.flac',reference_wav_path=H+'/voice.flac'); print('ready %.0f s, %d to say'%(time.time()-t0,len(Q)),flush=True)
F='facebook/wav2vec2-lv-60-espeak-cv-ft'; V={i:s for s,i in json.load(open(hf_hub_download(F,'vocab.json'))).items()}; W=Wav2Vec2ForCTC.from_pretrained(F).eval(); R=[]
for i,n,p,k in Q:
    N=(p[1:] if p[0]=='=' else '{%s}'%p) if p else n; x=['Throws it out to the left, and it\'s caught by %s. He picks up six.','%s on the carry, up the middle. Second and four.'][k]%N; torch.manual_seed(zlib.crc32(('%s%s%d'%(n,p,k)).encode())%2**31)
    w=next(M._generate_with_prompt_cache(target_text=x,prompt_cache=PC,inference_timesteps=10,cfg_value=2.0,retry_badcase=True))[0].float().numpy().reshape(-1); a=ss.resample_poly(w,16000,sr).astype(np.float32); a=np.pad((a-a.mean())/(a.std()+1e-7),(1600,1600))
    P=torch.softmax(W(torch.from_numpy(a)[None]).logits[0],-1); T=P.topk(3,-1); s=[]; last=-1
    for f in range(len(P)):
        c=int(T.indices[f,0])
        if c!=last and V[c][0]!='<': s.append([V[c],round(float(T.values[f,0]),2),f*20,[[V[int(q)],round(float(z),2)] for q,z in zip(T.indices[f,1:],T.values[f,1:])]])
        last=c
    R.append([n,p,k,s]); print('%-14s %-32s %s'%(n,p,' '.join(z[0] for z in s)),flush=True); json.dump(R,open(out,'w'),ensure_ascii=False)
print('done %.0f s'%(time.time()-t0))
