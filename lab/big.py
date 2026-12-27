# The four most natural made-up announcers, each calling a touchdown
import os,time,numpy as np,soundfile as sf,torch
from cast import load
TD="Leonard drops back. He's got time. He throws it deep, down the right side! It's caught by Downs! He's at the twenty! The ten! The five! Touchdown, Colts!"
ST={'x':'(excited, voice rising as the play develops, calling a big play on the radio)','y':'(thrilled, loud and fast, a live touchdown call)','z':'(more and more excited)'}
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); m=load(); sr=m.tts_model.sample_rate
    for k,s,c in (('x',1,2.0),('y',1,2.0),('x',2,1.7),('z',1,2.0)):
        t0=time.time(); torch.manual_seed(s); w=np.asarray(m.generate(text=ST[k]+TD,cfg_value=c,inference_timesteps=10,reference_wav_path='lab/ref/v%s.wav'%v),dtype=np.float32).reshape(-1); sf.write('out/big-%s_%s%d.flac'%(v,k,s),w,sr); print(k,s,'%.1f s of audio in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
