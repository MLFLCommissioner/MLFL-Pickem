# Booth 1 (a made-up announcer) again, but taking his time: longer passages with real pauses, in three moods, to copy his pacing from
import os,time,numpy as np,soundfile as sf,torch
from cast import load
CALM=["Second down and six, from the thirty-four. ... Cook gets the handoff, ... right up the middle, ... and he'll pick up about four. ... That's gonna bring up third and two.",
 "Allen, out of the shotgun. ... He takes the snap, ... looks to his right, ... throws it out to the left side, ... and it's caught by Shakir. ... He's brought down at the forty-one. A gain of nine.",
 "So it's third and one now, ... from the Buffalo forty-five. ... They give it to Cook, off the left side, ... and he's got it. ... That's a first down for the Bills.",
 "And the punt is away. ... It's a high one, ... fielded at the eighteen, ... and he's brought down right there, at the twenty-two."]
LIVE=["Third and eight. ... Allen drops back, ... here comes the pressure! ... He steps up, ... fires it over the middle, ... and it's caught by Kincaid! ... He's down to the thirty-two! First down, Buffalo!",
 "Allen fakes it to Cook, ... now he's looking deep, ... and he's going down! ... He's sacked, back at the thirty-one! ... That's a loss of nine.",
 "The kick is up! ... It's got the distance, ... and it's good! ... So the Bills lead it, ten to seven."]
BIG=["Allen goes deep, down the right side! ... It's caught by Coleman! He's at the thirty! The twenty! The ten! ... Touchdown, Buffalo!",
 "It's picked off! ... Intercepted by Douglas! ... He's got room! The forty! The thirty! He could go all the way! ... Touchdown!",
 "Cook breaks a tackle! ... He's loose! ... He's at midfield! The forty! The thirty! ... They finally catch him at the twenty-two!"]
TAG={'n':'','r':'(relaxed and conversational, unhurried, pausing between phrases)','p':'(live radio play-by-play, short phrases with natural pauses, warm)','x':'(excited, voice rising as the play develops, calling it live on the radio)','t':'(thrilled, a live touchdown call, deep voice)'}
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); m=load(); sr=m.tts_model.sample_rate; mood,tag,seed=v.split('_'); T={'calm':CALM,'live':LIVE,'big':BIG}[mood]; R='lab/ref/b1/%s.wav'%{'calm':'4','live':'1','big':'3'}[mood]
    for i,t in enumerate(T):
        t0=time.time(); torch.manual_seed(int(seed)*100+i); w=np.asarray(m.generate(text=TAG[tag]+t,cfg_value=2.0,inference_timesteps=10,reference_wav_path=R),dtype=np.float32).reshape(-1); sf.write('out/%s_%d.wav'%(run,i),w,sr); print(i,'%.1f s in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
