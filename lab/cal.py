# Voice B: which way of recording him keeps him the most like the sample that was picked
import os,sys,time,json,numpy as np,soundfile as sf,torch
from cast import TEXT
TD="Leonard drops back. He's got time. He throws it deep, down the right side! It's caught by Downs! He's at the twenty! The ten! The five! Touchdown, Colts!"
CALM=['Handoff to Taylor,| up the middle, for five.','Handoff to Jones,| off right tackle,| for five.','Give it to Smith, up the middle,| for nine.','Second and five,| from their own forty-three.','Leonard drops back,| throws left, complete.','Leonard drops back,| fires to the right side,| complete to Smith.','Throws left,| caught by Downs,| for six.','Leonard drops back, throws left, caught by Downs,| a gain of eight.','Caught by Downs, for twelve.| First down, Colts!','First and ten,| from the thirty-five.','Leonard takes the snap,| throws left, complete.','Throws left,| incomplete, intended for Downs.','Brought down by Smith.| That brings up second and ten.','Leonard, back to pass,| throws left, complete.','And the extra point is good.| The Colts lead,| fourteen| to seven.','Here\'s the kickoff.| It\'s a touchback.','For three.| Smith makes the stop.','There\'s a flag on the play.| Holding,| on the Colts,| ten yards.']
BIG=['Leonard, back to pass.| He throws it deep, down the right side!| And it\'s caught by Downs!','He throws it deep!| It\'s caught by Downs!| He\'s at the thirty!','He\'s at the thirty!| He\'s at the twenty!| The ten!| The five!| Touchdown!','He\'s at the ten! The five!| Touchdown, Colts!','Touchdown, Colts!| Taylor scores!','Leonard is in trouble!| He\'s sacked by Smith!','He throws it over the middle!| It\'s intercepted by Smith!','Handoff to Taylor!| Fumble!| The ball is loose!| Recovered by Smith!','The kick is up,| and it\'s good!','It\'s caught by Downs!| And he\'s got room to run!| To the forty!| The thirty!']
def load(dt):
    from huggingface_hub import snapshot_download
    p=snapshot_download('openbmb/VoxCPM2',local_dir='/tmp/vox'); c=json.load(open(p+'/config.json')); c['dtype']=dt; json.dump(c,open(p+'/config.json','w'))
    from voxcpm import VoxCPM
    return VoxCPM.from_pretrained(p,load_denoiser=False,optimize=False,device='cpu')
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); mode=v[0]; half='h' in v; m=load('bfloat16' if half else 'float32'); sr=m.tts_model.sample_rate; R='lab/ref/v63.wav'; B='lab/ref/v63big.wav'
    K={'a':dict(reference_wav_path=R,cfg_value=2.0),'c':dict(reference_wav_path=R,prompt_wav_path=R,prompt_text=TEXT,cfg_value=2.0),'x':dict(reference_wav_path=R,cfg_value=1.7),'f':dict(reference_wav_path=R,prompt_wav_path=B,prompt_text=TD,cfg_value=2.0),'g':dict(reference_wav_path=B,cfg_value=2.0)}[mode]; pre='(excited, voice rising as the play develops, calling a big play on the radio)' if mode=='x' else ''
    L=CALM if mode in 'ac' else BIG
    if half: L=L[:6]
    for i,t in enumerate(L):
        t0=time.time(); torch.manual_seed(100+i); w=np.asarray(m.generate(text=pre+t.replace('|',''),inference_timesteps=10,**K),dtype=np.float32).reshape(-1); sf.write('out/cal-%s_%02d.flac'%(v,i),w,sr); print(i,'%.1f s of audio in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
