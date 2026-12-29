# Whole calls by the made-up announcer, each said in one go.   cast-w_<list>_<i>of<n>   (the lists are in lab/takes_<list>.json)
import os,json,time,numpy as np,soundfile as sf,torch
from cal import load
def h32(s):
    h=2166136261
    for c in s.encode(): h=((h^c)*16777619)&0xffffffff
    return h
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); _,ls,sh=v.split('_'); i,n=map(int,sh.split('of')); J=json.load(open('lab/takes_%s.json'%ls))[i-1::n]; m=load('bfloat16' if os.uname().machine=='aarch64' else 'float32'); sr=m.tts_model.sample_rate; os.makedirs('out',exist_ok=True); au=0; T0=time.time()
    for t in J:
        t0=time.time(); torch.manual_seed(h32(t['id'])%2**31); w=np.asarray(m.generate(text=t['tag']+' '.join(b for _,b in t['seg']),cfg_value=2.0,inference_timesteps=10,reference_wav_path='lab/ref/c1/0.wav'),dtype=np.float32).reshape(-1); au+=len(w)/sr
        sf.write('out/%s.flac'%t['id'],w*min(1.,.97/max(1e-6,float(np.abs(w).max()))),sr,subtype='PCM_16'); print(t['id'],'%.1f s in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
    print('%.0f s of audio in %.0f s'%(au,time.time()-T0))
