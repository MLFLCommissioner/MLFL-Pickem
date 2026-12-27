# Voice B saying whole calls instead of pieces, at an easier pace
import os,time,json,numpy as np,soundfile as sf,torch
from cal import load
from calls import CALLS
D={'1':'A sixty-year-old American radio broadcaster, deep and slightly husky voice, calm authority, natural rhythm.',
 '2':'(relaxed and conversational, unhurried, with natural pauses)','3':'(easygoing, like he is telling a friend what he sees)'}
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); m=load('float32'); sr=m.tts_model.sample_rate; CFG=json.load(open('lab/how.json')); R='lab/ref/v63.wav'
    for name,pre,kw in (('plain','',dict(reference_wav_path=R,prompt_wav_path=R,prompt_text=CFG['calm']['text'].strip())),('ref','',dict(reference_wav_path=R)),('relaxed',D['2'],dict(reference_wav_path=R)),('friend',D['3'],dict(reference_wav_path=R))):
        L=[]; t0=time.time()
        for k,c in enumerate(CALLS): torch.manual_seed(50+k); L+=[np.asarray(m.generate(text=pre+c,cfg_value=2.0,inference_timesteps=10,**kw),dtype=np.float32).reshape(-1),np.zeros(int(sr*.55),np.float32)]
        a=np.concatenate(L); sf.write('out/vw_%s.flac'%name,np.clip(a,-1,1),sr); print('%s: %.1f s of audio in %.0f s'%(name,len(a)/sr,time.time()-t0),flush=True)
