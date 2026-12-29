# Whole calls by the made-up announcer, each said in one go.   cast-w_<list>_<i>of<n>   (the lists are in lab/takes_<list>.json)
import os,json,time,numpy as np,soundfile as sf,torch
from cal import load
def h32(s):
    h=2166136261
    for c in s.encode(): h=((h^c)*16777619)&0xffffffff
    return h
PC={}; PT=["Handoff to Gibbs, right up the middle, and he picks up five. Second and five, at the twenty-nine.","Goff takes the snap, throws it out to the left, and it's caught by {L AH0 P AO1 R T AH0}, who steps out of bounds at the thirty-five. That's enough for the first down.","Third and two. They give it to Gibbs, off left guard, and he's through! He's got room to run! He's at midfield! The forty! The thirty! The twenty! Nobody's gonna catch him! Touchdown, Detroit! Fifty-seven yards!","First and ten, Detroit. Gibbs again, out wide to the right this time, and he'll pick up about six before Wilson brings him down.","Goff takes the snap, throws it out to the left, and it's caught by {L AH0 P AO1 R T AH0}, who steps out of bounds at the thirty-five. That's enough for the first down."]
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); _,ls,sh=v.split('_'); i,n=map(int,sh.split('of')); J=json.load(open('lab/takes_%s.json'%ls))[i-1::n]; m=load('bfloat16' if os.uname().machine=='aarch64' else 'float32'); sr=m.tts_model.sample_rate; os.makedirs('out',exist_ok=True); au=0; T0=time.time()
    for t in J:
        t0=time.time(); torch.manual_seed(h32(t['id'].lstrip('BCDE'))%2**31); x=' '.join(b for _,b in t['seg']); how=t.get('how','A')
        if how=='C':
            q=t.get('pr',t['mood'])
            if q not in PC: PC[q]=m.tts_model.build_prompt_cache(prompt_text=PT[q],prompt_wav_path='lab/ref/c2/p%d.wav'%q,reference_wav_path='lab/ref/c1/0.wav')
            w=next(m.tts_model._generate_with_prompt_cache(target_text=x,prompt_cache=PC[q],inference_timesteps=10,cfg_value=t.get('cfg',1.7),retry_badcase=True))[0].float().numpy().reshape(-1)
        else: w=np.asarray(m.generate(text=t['tag']+x,cfg_value=2.0,inference_timesteps=10,reference_wav_path={'A':'lab/ref/c1/0.wav','B':'lab/ref/c2/calm.wav'}[how]),dtype=np.float32).reshape(-1)
        au+=len(w)/sr
        sf.write('out/%s.flac'%t['id'],w*min(1.,.97/max(1e-6,float(np.abs(w).max()))),sr,subtype='PCM_16'); print(t['id'],'%.1f s in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
    print('%.0f s of audio in %.0f s'%(au,time.time()-T0))
