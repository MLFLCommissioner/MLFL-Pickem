# Voice 2, calmer: the same made-up man, read three calmer ways, and the pieces the site would play
import os,time,subprocess,numpy as np,soundfile as sf,torch
T_CALM='Handoff to Taylor, up the middle, and he picks up about five. Second down and five now, from the Colts forty-three.'
T_SHORT='Second down and five now, from the Colts forty-three.'
T_BIG="Leonard takes the snap, drops back to pass. He's got time. Now he throws it deep down the right side! And it's caught by Downs! He's at the twenty! The ten! Touchdown, Colts!"
ROUTINE='Handoff to Taylor, up the middle, for five. Second and five, from the forty-three. Leonard, back to pass. He throws to the left side, and it\'s caught by Downs, who\'s brought down at the thirty-eight. First down, Colts.'
CALM=['Handoff to Taylor,','up the middle,','for five.','Second and five.','From the Colts forty-three.','Leonard, back to pass.','Throws it left,','Caught by Downs,','a gain of eight.','First down, Colts.','First and ten.','From the thirty-five.','Leonard drops back.','Throws over the middle,','Incomplete.','Intended for Downs.','Second and ten.','Leonard takes the snap.','The extra point is good.','Colts lead, fourteen to seven.','Taylor,','off left tackle,','Brought down by Smith.','Third and two.','Here\'s the kickoff.','Touchback.']
BIG=['Throws it deep, down the right side!','Caught by Downs!','He\'s at the twenty!','The ten!','Touchdown, Colts!','First down!','Intercepted by Gardner!','Sacked by Watt!','Fumble! The ball is loose!','And it\'s good!']
def go(run,eng,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); from qwen_tts import Qwen3TTSModel
    def save(n,w,sr):
        w=np.asarray(w,dtype=np.float32).reshape(-1); p='out/%s_%s'%(run,n); sf.write(p+'.flac',w,sr); return len(w)/sr
    def batch(m,texts,names,item,seed,k=6,**g):
        for i in range(0,len(texts),k):
            t0=time.time(); torch.manual_seed(seed+i); w,sr=m.generate_voice_clone(text=texts[i:i+k],language='English',voice_clone_prompt=[item]*len(texts[i:i+k]),**g); d=[save(n,x,sr) for n,x in zip(names[i:i+k],w)]; print(names[i:i+k],'%.1f s of audio in %.0f s'%(sum(d),time.time()-t0),flush=True)
    if eng=='qdesign':
        m=Qwen3TTSModel.from_pretrained('Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign',device_map='cpu',dtype=torch.float32,attn_implementation='sdpa')
        D='An American man in his fifties, a smooth, deep-voiced television football announcer. '
        for n,x in (('calm','Relaxed, low-key and conversational, like he is talking to a friend. Unhurried, steady, not shouting.'),('mid','Confident, relaxed and conversational, with a little energy. Not shouting.')):
            for s in (1,2):
                t0=time.time(); torch.manual_seed(s); w,sr=m.generate_voice_design(text=ROUTINE,language='English',instruct=D+x); print(n,s,'%.1f s of audio in %.0f s'%(save('%s%d'%(n,s),w[0],sr),time.time()-t0),flush=True)
        return
    m=Qwen3TTSModel.from_pretrained('Qwen/Qwen3-TTS-12Hz-1.7B-Base',device_map='cpu',dtype=torch.float32,attn_implementation='sdpa')
    who=m.create_voice_clone_prompt(ref_audio='lab/ref/full.wav',x_vector_only_mode=True)[0]
    if v=='A': it=who
    else:
        f,t={'B':('soft',T_CALM),'C':('short',T_SHORT),'E':('big',T_BIG)}[v]; it=m.create_voice_clone_prompt(ref_audio='lab/ref/%s.wav'%f,ref_text=t)[0]; it.ref_spk_embedding=who.ref_spk_embedding
    if v=='E':
        for s in (1,2,3): batch(m,BIG,['big%d_%d'%(i,s) for i in range(len(BIG))],it,s*100,k=5)
        batch(m,[T_BIG],['whole'],it,5); return
    batch(m,[ROUTINE,ROUTINE],['routine1','routine2'],it,11,k=1)
    for s in (1,2): batch(m,CALM,['calm%d_%d'%(i,s) for i in range(len(CALM))],it,s*100)
