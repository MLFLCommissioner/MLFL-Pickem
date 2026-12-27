# Which sample to carry on from: the same phrases, each said by itself, from every candidate.   pt-<sample>_<set>_<seeds>
import os,re,time,numpy as np,soundfile as sf,torch
from cal import load
import b1,one
R='lab/ref/b1/'; cl=one.cl
P={'A':('calm_r_1_1',b1.CALM[1]),'C':('calm_p_2_0',b1.CALM[0]),'D':('calm_p_1_2',b1.CALM[2]),'E':('calm_r_1_2',b1.CALM[2]),'F':('calm_n_1_3',b1.CALM[3]),'G':('calm_p_2_1',b1.CALM[1]),'H':('calm_n_1_0',b1.CALM[0]),'B':('calm_p_2_2',b1.CALM[2]),'L':('live_n_1_0',b1.LIVE[0]),'T':('big_t_1_2',b1.BIG[2]),'U':('big_t_1_1',b1.BIG[1]),'V':('big_t_1_0',b1.BIG[0])}
S={'c':one.C0+["Henry gets the handoff,","Brought down by Roquan Smith.","and it's caught by Lamb,","Tackled by Hamilton.","for a gain of eleven.","That's a first down.","And it goes out of bounds.","First and goal."],'l':one.C1+["Second and long.","He steps up.","and he's sacked by Hutchinson!","Touchback."],'b':one.C2+["Touchdown, Cowboys!","It's caught by Lamb!","The forty!","He could go all the way!","Lawrence has it!","He's at midfield!","What a run!"]}
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); m=load('bfloat16' if os.uname().machine=='aarch64' else 'float32'); sr=m.tts_model.sample_rate; q=v.split('_'); w,t=P[q[0]]; pc=m.tts_model.build_prompt_cache(prompt_text=cl(t),prompt_wav_path=R+w+'.wav',reference_wav_path=R+'0.wav')
    for s in map(int,q[2].split('+')):
        for i,x in enumerate(S[q[1]]):
            t0=time.time(); torch.manual_seed(s*1000+i); a=next(m.tts_model._generate_with_prompt_cache(target_text=x,prompt_cache=pc,inference_timesteps=10,cfg_value=2.0,retry_badcase=True))[0].float().numpy().reshape(-1); sf.write('out/pt-%s-%s_%02d_%d.flac'%(q[0],q[1],i,s),np.clip(a,-1,1),sr); print(i,s,'%.1f s in %.0f s'%(len(a)/sr,time.time()-t0),flush=True)
