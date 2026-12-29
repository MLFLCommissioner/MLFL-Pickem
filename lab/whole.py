# The same drive with every play said in one breath, start to finish, by the same made-up announcer.   cast-whole_<i>of<n>
import os,json,time,numpy as np,soundfile as sf,torch
from cal import load
G='{L AH0 P AO1 R T AH0}'
T=[(0,"Handoff to Gibbs, right up the middle, and he picks up five. Second and five, at the twenty-nine.",'(live radio play-by-play, relaxed and conversational, warm)'),
 (1,"Goff takes the snap, throws it out to the left, and it's caught by "+G+", who steps out of bounds at the thirty-five. That's enough for the first down.",'(live radio play-by-play, natural and conversational, picking up a little as the play develops)'),
 (0,"First and ten, Detroit. Gibbs again, out wide to the right this time, and he'll pick up about six before Wilson brings him down.",'(live radio play-by-play, relaxed and conversational, warm)'),
 (0,"Second and four now. Gibbs on the carry, left side, and there's not much there. Just a couple. So that'll bring up third and two, from their own forty-three.",'(live radio play-by-play, relaxed and conversational, warm)'),
 (2,"Third and two. They give it to Gibbs, off left guard, and he's through! He's got room to run! He's at midfield! The forty! The thirty! The twenty! Nobody's gonna catch him! Touchdown, Detroit! Fifty-seven yards!",'(live radio play-by-play, calm at the snap, then more and more excited as he breaks free, thrilled at the touchdown)'),
 (1,"And the extra point is good. So the Lions lead it, seventeen to ten.",'(live radio play-by-play, natural and conversational, warm)')]
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); i,n=map(int,v.split('_')[1].split('of')); J=[(q,m,s) for s in range(3) for m in 'pr' for q in range(len(T))][i-1::n]; C=json.load(open('lab/say_cfg.json')); m=load('bfloat16' if os.uname().machine=='aarch64' else 'float32'); M=m.tts_model; sr=M.sample_rate; os.makedirs('out',exist_ok=True); PC={}
    for q,mode,s in J:
        mood,t,tag=T[q]; t0=time.time(); torch.manual_seed(s*1000+q*7+(500 if mode=='r' else 0)); p=C['prompts'][mood]
        if mode=='p':
            if mood not in PC: PC[mood]=M.build_prompt_cache(prompt_text=p['text'],prompt_wav_path=p['wav'],reference_wav_path=p['ref'])
            w=next(M._generate_with_prompt_cache(target_text=t,prompt_cache=PC[mood],inference_timesteps=10,cfg_value=1.7,retry_badcase=True))[0].float().numpy().reshape(-1)
        else: w=np.asarray(m.generate(text=tag+t,cfg_value=2.0,inference_timesteps=10,reference_wav_path=p['ref']),dtype=np.float32).reshape(-1)
        sf.write('out/w%d%s%d.flac'%(q,mode,s),w*min(1.,.97/max(1e-6,float(np.abs(w).max()))),sr,subtype='PCM_16'); print(q,mode,s,'%.1f s in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
