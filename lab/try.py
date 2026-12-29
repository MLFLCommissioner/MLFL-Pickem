import sys,os,time,json,subprocess
run=sys.argv[1]; eng,v=run.split('-',1); sys.path.insert(0,'lab')
if eng=='ph' and v=='2': import ph2; ph2.go(run,v); sys.exit()
if eng=='ph': import ph; ph.go(run,v); sys.exit()
if eng=='nm2': import nm2; nm2.go(run,v); sys.exit()
if eng=='vo': import vo; vo.go(run,v); sys.exit()
if eng=='nm3': import nm3; nm3.go(run,v); sys.exit()
import numpy as np, soundfile as sf, torch
torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False)
if eng=='vw': import vw; vw.go(run,v.split('@')[0]); sys.exit()
if eng in ('qclone','qdesign'): import two; two.go(run,eng,v); sys.exit()
if eng=='qctx': import ctx; ctx.go(run,v); sys.exit()
if eng=='vctx': import vctx; vctx.go(run,v); sys.exit()
if eng=='rec': import rec; rec.go(run,v.split('@')[0]); sys.exit()
if eng=='cal': import cal; cal.go(run,v.split('@')[0]); sys.exit()
if eng=='nm': import nm; nm.go(run,v.split('@')[0]); sys.exit()
if eng=='big': import big; big.go(run,v.split('@')[0]); sys.exit()
if eng=='en': import en; en.go(run,v.split('@')[0]); sys.exit()
if eng=='pt': import pt; pt.go(run,v.split('@')[0]); sys.exit()
if eng=='say' and v.startswith('w_'): import wh2; wh2.go(run,v.split('@')[0]); sys.exit()
if eng=='say': import sayit; sayit.go(run,v.split('@')[0]); sys.exit()
if eng=='one': import one; one.go(run,v.split('@')[0]); sys.exit()
if eng=='bur': import bur; bur.go(run,v.split('@')[0]); sys.exit()
if eng=='b1': import b1; b1.go(run,v.split('@')[0]); sys.exit()
if eng=='pbp': import pbp; pbp.go(run,v.split('@')[0]); sys.exit()
if eng=='cast' and v.startswith('w_'): import wh; wh.go(run,v.split('@')[0]); sys.exit()
if eng=='cast' and v.startswith('whole'): import whole; whole.go(run,v.split('@')[0]); sys.exit()
if eng=='cast': import cast; cast.go(run,v.split('@')[0]); sys.exit()
# Made-up announcers, described in words. None of them is a real person.
D={'a':'A veteran American football play-by-play announcer calling a game live on the radio. A man in his late forties with a big, warm baritone with a little gravel in it. He talks fast and naturally, like a real person reacting to what he sees, and his voice climbs into a thrilled shout when a big play happens.',
   'b':'An American man in his fifties, a smooth, deep-voiced television football announcer. Confident, relaxed and conversational between plays, then louder, faster and genuinely excited as the play develops.',
   'c':'An energetic American male sports commentator in his thirties with a bright, punchy, slightly raspy voice. Speaks quickly, lots of natural ups and downs, and goes wild on touchdowns.',
   'd':'A passionate hometown football radio announcer, American man, raspy and emotional, half talking and half shouting over a loud stadium crowd, almost losing his voice when his team scores.'}
CALM='Handoff to Taylor, up the middle, and he picks up about five. Second down and five now, from the Colts forty-three.'
BIG="Leonard takes the snap, drops back to pass. He's got time. Now he throws it deep down the right side! And it's caught by Downs! He's at the twenty! The ten! Touchdown, Colts!"
def save(name,w,sr,t0):
    w=np.asarray(w,dtype=np.float32).reshape(-1); p='out/%s_%s'%(run,name); sf.write(p+'.wav',w,sr); subprocess.run(['ffmpeg','-y','-v','error','-i',p+'.wav','-b:a','128k',p+'.mp3'],check=True)
    if not name.startswith('ref'): os.remove(p+'.wav')
    print('%s: %.1f s of audio in %.0f s'%(name,len(w)/sr,time.time()-t0),flush=True)
if eng=='vox':
    from huggingface_hub import snapshot_download
    p=snapshot_download('openbmb/VoxCPM2',local_dir='/tmp/vox'); c=json.load(open(p+'/config.json')); print('type of numbers:',c.get('dtype')); c['dtype']='float32'; json.dump(c,open(p+'/config.json','w'))
    from voxcpm import VoxCPM
    m=VoxCPM.from_pretrained(p,load_denoiser=False,optimize=False,device='cpu'); sr=m.tts_model.sample_rate
    def g(name,text,seed=1,**k):
        t0=time.time(); torch.manual_seed(seed); w=m.generate(text=text,cfg_value=k.pop('cfg',2.0),inference_timesteps=k.pop('steps',10),**k); save(name,w,sr,t0)
    for s in (1,2): g('full%d'%s,'(%s)%s %s'%(D[v],CALM,BIG),s)
    g('ref','(%s)%s'%(D[v],CALM),3)
    g('shout','(shouting with excitement, fast, a live touchdown call)'+BIG,4,reference_wav_path='out/%s_ref.wav'%run)
    for i,t in enumerate(['Handoff to Taylor,','up the middle,','for five.','Leonard, back to pass.','Throws it deep, right side!','Caught by Downs!','Touchdown, Colts!']): g('piece%d'%i,('(shouting with excitement)' if '!' in t else '')+t,5,reference_wav_path='out/%s_ref.wav'%run)
elif eng=='qwen':
    from qwen_tts import Qwen3TTSModel
    m=Qwen3TTSModel.from_pretrained('Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign',device_map='cpu',dtype=torch.float32,attn_implementation='sdpa')
    def g(name,text,ins,seed=1):
        t0=time.time(); torch.manual_seed(seed); w,sr=m.generate_voice_design(text=text,language='English',instruct=ins); save(name,w[0],sr,t0)
    for s in (1,2): g('full%d'%s,CALM+' '+BIG,D[v],s)
    g('ref',CALM,D[v],3); g('shout',BIG,D[v]+' Right now he is shouting with excitement.',4)
elif eng=='ming':
    sys.path.insert(0,'ming'); from ming_tts import MingTTS
    try: import pynini; tn=True
    except Exception: tn=False
    m=MingTTS('inclusionAI/Ming-3.0-tts-0.5B',device='cpu',text_normalization=tn); sr=m.sample_rate
    def g(name,text,seed=1,**k):
        t0=time.time(); torch.manual_seed(seed); w=m.synthesize(text=text,**k); save(name,w.float().numpy(),sr,t0)
    for s in (1,2): g('design%d'%s,CALM+' '+BIG,s,task='VOICE_DESIGN',controls={'style':D[v]},use_zero_spk_emb=True)
    g('free1',CALM+' '+BIG,1,task='FREEFORM',instruction=D[v],use_zero_spk_emb=True)
