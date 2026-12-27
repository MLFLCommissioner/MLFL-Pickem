# Phonon 31M (Apache 2.0), small enough to run on the phone itself: he'd say every call whole, and never the same way twice. Its ready-made voices are free to use too.
import os,time,json,shutil,numpy as np,soundfile as sf,ptts
from huggingface_hub import hf_hub_download
from calls import CALLS
VO={'easton':'LMDIYE0Oa377Qh6Z','micah':'40QrMVgAxFiUnP9f','trevor':'0zLApsZfVLLNaEGl','russell':'_6Aslh2DxfmnRLmP','preston':'qIxlZ7Ei8KvWlyQH','miles':'d9XCyhjo4JhkHF1d','sterling':'6MFfc37kq0sBjBjy'}
def go(run,v):
    ptts.set_num_threads(min(4,os.cpu_count())); os.makedirs('out/model/voices',exist_ok=True)
    for f in ('config.json','tokenizer.json','model.q8.gguf','LICENSE','README.md'): shutil.copy(hf_hub_download('gradium/phonon-31m-en',f),'out/model/'+f)
    t0=time.time(); T=ptts.TTS('out/model',lang='en',quant='q8'); print('ready in %.1f s'%(time.time()-t0),flush=True)
    for n,i in VO.items(): p=hf_hub_download('gradium/phonon-voices','voices/%s.safetensors'%i); shutil.copy(p,'out/model/voices/%s.safetensors'%n); T.add_voice(n,p)
    def one(name,voice,temp,dd,seed=1):
        T.set_conditions({'duration_delta':dd}); t0=time.time(); L=[]
        for k,c in enumerate(CALLS): L+= [T.synth(c,voice=voice,temperature=temp,seed=seed*100+k),np.zeros(int(T.sample_rate*.55),np.float32)]
        a=np.concatenate(L); sf.write('out/ph_%s.flac'%name,np.clip(a,-1,1),T.sample_rate); print('%s: %.1f s of audio in %.1f s'%(name,len(a)/T.sample_rate,time.time()-t0),flush=True)
    for n in VO: one(n,n,.5,0.)
    for n in ('sterling','russell','trevor','preston','miles'):
        one(n+'_t3',n,.3,0.); one(n+'_t7',n,.7,0.,2); one(n+'_slow',n,.5,.2,3); one(n+'_t8s',n,.8,.15,4)
