# Casting call for the booth: deep-voiced football announcers, all made up from a written description (none is a real person), each calling the same drive.
import os,time,numpy as np,soundfile as sf,torch
from cast import load
D={'1':'A legendary American football television announcer in his sixties. Very deep, warm, resonant voice, commanding and dramatic, with big natural ups and downs.',
 '2':'An American radio football play-by-play man in his fifties. Big booming bass voice, gravelly and warm, passionate, swinging from quiet to loud.',
 '3':'A veteran network sports broadcaster. Deep, velvety, rich low voice, smooth and confident, lively and expressive, clear American accent.',
 '4':'An old-school football film narrator. Extremely deep, thunderous, majestic voice, slow and dramatic, every word has weight.',
 '5':'A Southern college football radio announcer in his sixties. Deep, husky, warm voice with a drawl, a storyteller, full of feeling.',
 '6':'A Midwestern football radio announcer, a big barrel-chested man. Gruff, very low chest voice, hearty and tough, punchy phrases.',
 '7':'A prime-time football broadcaster in his forties. Low, full, powerful voice, crisp and energetic, speaking over a loud stadium crowd.',
 '8':'A very deep-voiced American stadium announcer. Huge, low, booming voice, larger than life, thrilled by the game.',
 '9':'A smooth American sportscaster in his fifties with a very deep, soulful bass voice, relaxed swagger, playful rises and falls.',
 '10':'A raspy, deep-voiced East Coast football radio announcer, intense and emotional, leaning into every word.',
 '11':'A Texas football radio announcer in his fifties. Deep, warm, twangy low voice, big personality, colorful and excited.',
 '12':'An older American play-by-play announcer with a rich, low, slightly gravelly voice, warm and wise, relaxed until the big play.'}
A='Second and six, from the thirty-four. Cook gets the handoff, right up the middle, and he picks up about four.'
CALLS=[("Third and two now. Allen takes the snap, fires to the left side, and it's caught by Shakir! He's brought down at the forty-five, and that'll move the chains.",''),
 ("First and ten, Buffalo. Allen, back to pass. He's got time. He goes deep, down the right side...",'(building up, voice rising)'),
 ("It's caught by Coleman! He's at the thirty! The twenty! The ten! Touchdown, Buffalo!",'(thrilled, roaring, a live touchdown call in a deep voice)'),
 ("The extra point is good. So the Bills lead it now, fourteen to seven, with just under six minutes to go in the third.",'')]
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); m=load(); sr=m.tts_model.sample_rate; d,s=v.split('_'); R='out/%s_0.wav'%run
    def say(t,seed,**k): torch.manual_seed(seed); return np.asarray(m.generate(text=t,cfg_value=2.0,inference_timesteps=10,**k),dtype=np.float32).reshape(-1)
    t0=time.time(); w=say('(%s)%s'%(D[d],A),int(s)); sf.write(R,w,sr); print('ref %.1f s in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
    for i,(t,tag) in enumerate(CALLS): t0=time.time(); w=say(tag+t,int(s)*10+i,reference_wav_path=R); sf.write('out/%s_%d.wav'%(run,i+1),w,sr); print(i,'%.1f s in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
