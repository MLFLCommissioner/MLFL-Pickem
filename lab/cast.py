# Trying out calmer, more natural announcers. All of them are made up from a written description; none is a real person.
import os,time,json,numpy as np,soundfile as sf,torch
D={'1':'A man in his fifties with a deep, warm, natural voice, calling a football game on the radio. Calm, relaxed and conversational, low-pitched, unhurried.',
 '2':'An American man in his fifties, a smooth, deep-voiced television football announcer. Relaxed, low and steady, matter-of-fact, like an ordinary play early in the game.',
 '3':'A veteran play-by-play announcer, late forties, rich low baritone with a little gravel. He talks like a real person, easygoing, with small natural ups and downs.',
 '4':'A middle-aged American man with a low chest voice, casual and natural, describing a football play to a friend. Not shouting.',
 '5':'A seasoned sportscaster with a deep, resonant, confident voice. Measured and composed, lightly energetic, clear.',
 '6':'A sixty-year-old American radio broadcaster, deep and slightly husky voice, calm authority, natural rhythm.',
 '7':'A man in his forties with a deep, friendly voice, football radio announcer, relaxed and natural, mild excitement, medium pace.'}
TEXT='Handoff to Taylor, up the middle, for five. Second and five, from the forty-three. Leonard drops back, throws left, caught by Downs, for a gain of eight.'
def load():
    from huggingface_hub import snapshot_download
    p=snapshot_download('openbmb/VoxCPM2',local_dir='/tmp/vox'); c=json.load(open(p+'/config.json')); c['dtype']='float32'; json.dump(c,open(p+'/config.json','w'))
    from voxcpm import VoxCPM
    return VoxCPM.from_pretrained(p,load_denoiser=False,optimize=False,device='cpu')
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); t0=time.time(); m=load(); sr=m.tts_model.sample_rate; print('ready in %.0f s'%(time.time()-t0),flush=True); d,ss=v.split('_')
    for s in ss.split('+'):
        st=s.split('x'); t0=time.time(); torch.manual_seed(int(st[0])); w=np.asarray(m.generate(text='(%s)%s'%(D[d],TEXT),cfg_value=2.0,inference_timesteps=int(st[1]) if len(st)>1 else 10),dtype=np.float32).reshape(-1); sf.write('out/%s.flac'%run.replace('_'+ss,'_'+s).replace('@','-'),w,sr); print(d,s,'%.1f s of audio in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
