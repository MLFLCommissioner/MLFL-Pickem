# Small side-by-side tests: a list of things to say, each with its own sample and settings.   en-<i>of<n>   (lab/en.json)
import os,time,json,numpy as np,soundfile as sf,torch
from cal import load
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); J=json.load(open('lab/en.json')); i,n=map(int,v.split('of')); m=load('bfloat16' if os.uname().machine=='aarch64' else 'float32'); sr=m.tts_model.sample_rate; PC={}
    for q in range(i-1,len(J['L']),n):
        k,text,seed,steps,cfg=J['L'][q]; p=J['P'][k]; t0=time.time()
        if k not in PC: PC[k]=m.tts_model.build_prompt_cache(prompt_text=p['text'],prompt_wav_path=p['wav'],reference_wav_path=p['ref'])
        torch.manual_seed(seed); a=next(m.tts_model._generate_with_prompt_cache(target_text=text,prompt_cache=PC[k],inference_timesteps=steps,cfg_value=cfg,retry_badcase=True))[0].float().numpy().reshape(-1); sf.write('out/en-%04d.flac'%q,a*min(1.,.97/max(1e-6,float(np.abs(a).max()))),sr); print(q,k,'%.1f s in %.0f s'%(len(a)/sr,time.time()-t0),flush=True)
