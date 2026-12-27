# The same made-up man, read by the most lifelike of the three programs. "|" marks where the site would cut.
import os,time,json,numpy as np,soundfile as sf,torch
T_CALM='Handoff to Taylor, up the middle, and he picks up about five. Second down and five now, from the Colts forty-three.'
T_BIG="Leonard takes the snap, drops back to pass. He's got time. Now he throws it deep down the right side! And it's caught by Downs! He's at the twenty! The ten! Touchdown, Colts!"
CALM=['Handoff to Taylor, off right tackle,| for three.','Handoff to Taylor, up the middle,| for nine.','Give it to Smith, around the left end,| for five.','Second and five,| from the Colts forty-three.','Leonard drops back,| throws over the middle,| complete to Smith.','Williams drops back,| throws left,| caught by Jones.','Throws to the right side,| caught by Downs,| for six.','Throws over the middle,| complete to Smith,| for a gain of eight.','For twelve yards.| First down, Colts.','First and ten,| from the thirty-five.','Leonard takes the snap,| throws right,| incomplete.','Williams looks to throw,| fires over the middle,| incomplete, intended for Smith.','Throws left,| incomplete, intended for Downs.','Brought down by Smith.| That brings up second and ten.','Leonard, back to pass,| throws over the middle,| caught by Smith.','And the extra point is good.| The Colts lead,| fourteen to seven.']
BIG=['Leonard, back to pass,| throws it deep, down the right side!','Throws it deep, down the left side!| Caught by Downs!| He\'s at the thirty!','Caught by Smith!| He\'s at the twenty!| The ten! The five!| Touchdown!','He\'s at the ten! The five!| Touchdown, Colts!','He breaks free!| To the forty! The thirty!| The twenty!','Leonard is in trouble!| Sacked by Smith!','Throws over the middle!| Intercepted by Smith!']
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False)
    from huggingface_hub import snapshot_download
    p=snapshot_download('openbmb/VoxCPM2',local_dir='/tmp/vox'); c=json.load(open(p+'/config.json')); c['dtype']='float32'; json.dump(c,open(p+'/config.json','w'))
    from voxcpm import VoxCPM
    m=VoxCPM.from_pretrained(p,load_denoiser=False,optimize=False,device='cpu'); sr=m.tts_model.sample_rate; mode,seed,part=v.split('_'); seed=int(seed); a,b=map(int,part.split('of')); full='lab/ref/full.wav'
    L=BIG if mode in ('e','f') else CALM; K={'a':dict(reference_wav_path=full),'b':dict(reference_wav_path=full),'c':dict(reference_wav_path=full,prompt_wav_path='lab/ref/calm.wav',prompt_text=T_CALM),'e':dict(reference_wav_path=full),'f':dict(reference_wav_path=full,prompt_wav_path='lab/ref/big.wav',prompt_text=T_BIG)}[mode]
    pre={'b':'(relaxed, conversational football play-by-play, not shouting)','e':'(shouting with excitement, a live football call)'}.get(mode,'')
    for i,t in enumerate(L):
        if i%b!=a-1: continue
        t0=time.time(); torch.manual_seed(seed*1000+i); w=np.asarray(m.generate(text=pre+t.replace('|',''),cfg_value=2.0,inference_timesteps=10,**K),dtype=np.float32).reshape(-1); sf.write('out/%s-%s_%d_%02d.flac'%(run.split('-')[0],mode,seed,i),w,sr); print(i,'%.1f s of audio in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
