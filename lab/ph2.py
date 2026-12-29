# The same drive by the small voice program that runs on the phone itself (Phonon, Apache 2.0, with its own ready-made voices): every play in one breath.   ph-2
import os,time,shutil,numpy as np,soundfile as sf,ptts
from huggingface_hub import hf_hub_download
VO={'easton':'LMDIYE0Oa377Qh6Z','micah':'40QrMVgAxFiUnP9f','trevor':'0zLApsZfVLLNaEGl','russell':'_6Aslh2DxfmnRLmP','preston':'qIxlZ7Ei8KvWlyQH','miles':'d9XCyhjo4JhkHF1d','sterling':'6MFfc37kq0sBjBjy','silas':'xPDpsV3F592srkjA','mortlake':'lX3LavMNdlIbgEHH','aldric':'gSgG5Tor0GPEnqzC','bramwell':'y2eiKxtQo2B67deU'}
T0=["Handoff to Gibbs, right up the middle, and he picks up five. Second and five, at the twenty-nine.",
 "Goff takes the snap, throws it out to the left, and it's caught by La Porta, who steps out of bounds at the thirty-five. That's enough for the first down.",
 "First and ten, Detroit. Gibbs again, out wide to the right this time, and he'll pick up about six before Wilson brings him down.",
 "Second and four now. Gibbs on the carry, left side, and there's not much there. Just a couple. So that'll bring up third and two, from their own forty-three.",
 "Third and two. They give it to Gibbs, off left guard, and he's through! He's got room to run! He's at midfield! The forty! The thirty! The twenty! Nobody's gonna catch him! Touchdown, Detroit! Fifty-seven yards!",
 "And the extra point is good. So the Lions lead it, seventeen to ten."]
def go(run,v):
    ptts.set_num_threads(min(4,os.cpu_count())); os.makedirs('out',exist_ok=True); os.makedirs('/tmp/phm',exist_ok=True)
    for f in ('config.json','tokenizer.json','model.q8.gguf'): shutil.copy(hf_hub_download('gradium/phonon-31m-en',f),'/tmp/phm/'+f)
    T=ptts.TTS('/tmp/phm',lang='en',quant='q8')
    for n,i in VO.items(): T.add_voice(n,hf_hub_download('gradium/phonon-voices','voices/%s.safetensors'%i))
    for n in VO:
        for temp in (.5,.8):
            T.set_conditions({'duration_delta':0.}); t0=time.time(); s=0
            for q,t in enumerate(T0): a=T.synth(t,voice=n,temperature=temp,seed=q+7); s+=len(a)/T.sample_rate; sf.write('out/%s_%d_%d.flac'%(n,int(temp*10),q),np.clip(a,-1,1),T.sample_rate)
            print(n,temp,'%.1f s in %.1f s'%(s,time.time()-t0),flush=True)
