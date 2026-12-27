# Each phrase said all by itself (carrying on from a sample of the same announcer), or in a passage where every phrase is its own sentence.
# one-<prompt>_<set>_<seed>[_<i>of<n>]
import os,re,time,numpy as np,soundfile as sf,torch
from cal import load
import b1,bur
C0=["from the thirty-four.","and he picks up four.","Third and two now.","He's brought down at the forty-five.","And that'll move the chains.","First and ten, Buffalo.","The extra point is good.","fourteen to seven.","in the third.","Second and one.","Brought down by Bosa.","for a gain of six.","and it's incomplete.","intended for Kittle.","Fair catch, at the eighteen.","That brings up third and four.","That'll be a touchback.","There's a flag on the play.","on the Bills.","Ten yards.",
"Second and six,","Cook gets the handoff,","right up the middle,","Allen takes the snap,","fires it out to the left,","and it's caught by Shakir,","So it's the Bills on top,","Just under six minutes left,","Allen, back to pass,","off right tackle,","complete to Kincaid,","Handoff to Jacobs,"]
C1=["He's got time.","He goes deep, down the right side...","he's in trouble,","and he's sacked by Parsons!","That's a loss of nine.","The kick is up...","And it's good!","He's finally brought down at the twenty-two!","A gain of thirty-four!","First down, Cowboys!"]
C2=["It's caught by Coleman!","He's at the thirty!","The twenty!","The ten!","Touchdown, Bills!","Coleman scores!","What a catch!","It's intercepted!","Diggs has it!","He's running it back!","Listen to this crowd!","And the ball is out!","And he's got room to run!"]
up=lambda s:s[0].upper()+s[1:]
dots=lambda t:' '.join(up(re.sub(r',$','.',x.strip())) for x in re.split(r'\s*\.\.\.\s+',t) if x.strip())   # every phrase its own sentence
P0=[dots(t) for t in bur.CALM]
SETS={'c':C0,'l':C1,'b':C2,'p':P0}
R='lab/ref/b1/'; Z='Second and six, from the thirty-four. Cook gets the handoff, right up the middle, and he picks up about four.'; cl=lambda t:re.sub(r'\s*\.\.\.\s*',' ',t).strip()
P={'A':(R+'calm_r_1_1.wav',cl(b1.CALM[1])),'B':(R+'calm_p_2_2.wav',cl(b1.CALM[2])),'O':(R+'0.wav',Z),'L':(R+'live_n_1_0.wav',cl(b1.LIVE[0])),'T':(R+'big_t_1_2.wav',cl(b1.BIG[2])),'X':(R+'big_x_1_2.wav',cl(b1.BIG[2])),'N':(None,None)}
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); half=os.uname().machine=='aarch64'; m=load('bfloat16' if half else 'float32'); sr=m.tts_model.sample_rate; q=v.split('_'); pw,pt=P[q[0]]; L=[(i,t,int(s)) for s in q[2].split('+') for i,t in enumerate(SETS[q[1]])]
    if len(q)>3: i,n=map(int,q[3].split('of')); L=L[i-1::n]
    K=dict(reference_wav_path=R+'0.wav',prompt_wav_path=pw,prompt_text=pt) if pw else dict(reference_wav_path=R+'0.wav')
    for i,t,s in L:
        t0=time.time(); torch.manual_seed(s*1000+i); w=np.asarray(m.generate(text=(b1.TAG['p'] if not pw else '')+t,cfg_value=2.0,inference_timesteps=10,**K),dtype=np.float32).reshape(-1); sf.write('out/one-%s-%s_%02d_%d.flac'%(q[0],q[1],i,s),w,sr); print(i,s,'%.1f s in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
