# Records whole calls by the made-up announcer, and listens to each one on the spot: if it isn't right, he says it again, and the best one is kept.
#   say-w_<list>_<i>of<n>   (the lists are in lab/takes_<list>.json; the newest version on the branch is used)
import os,sys,json,time,subprocess,urllib.request,numpy as np,soundfile as sf,scipy.signal as ss,torch
sys.path[:0]=['lab/whole','lab']
from cal import load
P0="Handoff to Gibbs, right up the middle, and he picks up five. Second and five, at the twenty-nine."
BIG='(live radio play-by-play, calm at the snap, then more and more excited as he breaks free, thrilled at the touchdown)'
def h32(s):
    h=2166136261
    for c in s.encode(): h=((h^c)*16777619)&0xffffffff
    return h
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); _,ls,sh=v.split('_'); i,n=map(int,sh.split('of')); T0=time.time(); LIM=float(os.environ.get('MINUTES','325'))*60
    f='lab/takes_%s.json'%ls
    subprocess.run(['git','fetch','-q','--depth','1','origin','voice-lab']); subprocess.run(['git','checkout','-q','FETCH_HEAD','--',f,'lab/whole'])   # lists can be finished while others are being recorded
    J=json.load(open(f))[i-1::n]; os.environ['VOICEPRINT']='/tmp/print.onnx'
    if not os.path.exists('/tmp/print.onnx'): urllib.request.urlretrieve('https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/wespeaker_en_voxceleb_resnet34_LM.onnx','/tmp/print.onnx')
    from grade import grade
    m=load('bfloat16' if os.uname().machine=='aarch64' else 'float32'); sr=m.tts_model.sample_rate; PC=m.tts_model.build_prompt_cache(prompt_text=P0,prompt_wav_path='lab/ref/c2/p0.wav',reference_wav_path='lab/ref/c1/0.wav'); os.makedirs('out',exist_ok=True); R=[]; au=tk=0; print(len(J),'to say, ready in %.0f s'%(time.time()-T0),flush=True)
    for q,t in enumerate(J):
        x=' '.join(b for _,b in t['seg']); best=None; mx=(3 if t['val']>.1 else 2) if time.time()-T0<LIM*.9 else 1
        for k in range(mx):
            torch.manual_seed(h32('%s#%d'%(t['id'],k+t.get('from',0)))%2**31)
            try:
                if t['mood']==2: w=np.asarray(m.generate(text=t.get('tag',BIG)+x,cfg_value=2.0,inference_timesteps=10,reference_wav_path='lab/ref/c1/0.wav'),dtype=np.float32).reshape(-1)
                else: w=next(m.tts_model._generate_with_prompt_cache(target_text=x,prompt_cache=PC,inference_timesteps=10,cfg_value=2.0,retry_badcase=True))[0].float().numpy().reshape(-1)
                a=(ss.resample_poly(w,24000,sr) if sr!=24000 else w).astype(np.float32); r=grade(a,t['seg'],t['mood'])
            except Exception as e: print('!!',t['id'],repr(e)[:160],flush=True); continue
            tk+=1; au+=len(a)/24000; r['take']=k
            if best is None or r['s']<best[0]['s']: best=(r,a)
            if r['s']<=.8: break
        if best is None: continue
        r,a=best; r['id']=t['id']; pk=float(np.abs(a).max()); r['gain']=round(min(1.,.97/max(1e-6,pk)),4); sf.write('out/%s.flac'%t['id'],a*r['gain'],24000,subtype='PCM_16'); R.append(r); json.dump(R,open('out/w-%s-%03d.json'%(ls,i),'w'),default=float)
        if q%10==9 or q==len(J)-1: print('%d/%d  %d takes, %.0f s of audio, %.0f min, good %.0f%%'%(q+1,len(J),tk,au,(time.time()-T0)/60,100*np.mean([z['s']<=.8 for z in R])),flush=True)
        if time.time()-T0>LIM: print('out of time',flush=True); break
