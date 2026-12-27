# Short phrases with real pauses between them, the way a radio man talks. Each phrase can then be lifted out whole, at the pause, with nothing cut in half.
# bur-<voice><prompt>_<set>_<seeds>_<i>of<n>
import os,time,numpy as np,soundfile as sf,torch
from cal import load
import b1
CALM=["Second and six, ... from the forty-one. ... Harris gets the handoff, ... off right tackle, ... and he picks up three. ... Third and three.",
"First and ten, ... from the thirty-four. ... Handoff to Jacobs, ... right up the middle, ... for two. ... Second and eight.",
"Second and nine. ... Cook gets the handoff, ... to the outside, on the left, ... and he picks up seven. ... Third and two now.",
"Williams on the carry, ... straight ahead, ... and he picks up four. ... Brought down by Bosa.",
"Allen takes the snap, ... throws it over the middle, ... complete to Kincaid, ... for eight.",
"Stroud drops back, ... fires to the left side, ... caught by Collins, ... for a gain of six.",
"Herbert looks to throw, ... throws it to the right, ... and it's caught by Shakir. ... He's brought down at the thirty-eight. ... A gain of eleven.",
"Burrow, back to pass, ... quick throw to the right, ... and it's caught by Chase. ... He's brought down at the forty-five. ... Second and one.",
"Barkley gets the handoff, ... around the left end, ... and he picks up twelve. ... And that'll move the chains. ... First and ten, Philadelphia.",
"He's out of bounds at the forty. ... That's a first down. ... First and ten, Buffalo. ... Just over nine minutes left, ... in the second.",
"The extra point is good. ... So the Lions lead it now, ... seventeen to ten. ... Just under six minutes to go, ... in the fourth.",
"The extra point is good. ... So the Bills lead it now, ... twenty-one to seventeen. ... Four minutes left, ... in the third.",
"And the kick is good. ... So it's the Chiefs on top, ... fourteen to seven. ... We're in the second quarter.",
"Purdy, back to pass, ... throws it out to the left, ... and it's incomplete. ... Intended for Kittle. ... Fourth down."]
LIVE=["Allen, back to pass. ... He's got time. ... He goes deep, down the left side... ... It's caught by Worthy! ... They finally catch him at the twenty-two!",
"Stafford drops back. ... Looks deep. ... He goes deep, down the right side... ... It's caught by Nacua! ... What a catch!",
"Prescott drops back, ... he's in trouble, ... and he's sacked by Parsons! ... That's a loss of nine.",
"Third and eight. ... Love, out of the shotgun, ... fires it over the middle, ... and it's caught by Reed! ... First down, Green Bay!"]
BIG=["He lets it go, deep down the middle... ... It's caught by Coleman! ... He's got a step! ... Touchdown, Carolina!",
"He breaks free! ... He's at the thirty! ... The twenty! ... The ten! ... Touchdown, Detroit! ... What a run!",
"He's at the ten! ... The five! ... Touchdown, Buffalo! ... Coleman takes it in! ... Listen to this crowd!",
"It's intercepted! ... Hamilton has it! ... He's running it back! ... He's at the forty! ... The thirty!",
"He goes deep, down the right side... ... It's caught by Jefferson! ... Look at him go! ... Touchdown, Minnesota!"]
SETS={'calm':CALM,'live':LIVE,'big':BIG}
R='lab/ref/b1/'
# the sample he sounds like, and the one he carries on from (its words too)
P={'b1A':(R+'0.wav',R+'calm_r_1_1.wav',b1.CALM[1]),'b1B':(R+'0.wav',R+'calm_p_2_2.wav',b1.CALM[2]),'b1L':(R+'0.wav',R+'live_n_1_0.wav',b1.LIVE[0]),'b1T':(R+'0.wav',R+'big_t_1_2.wav',b1.BIG[2]),'b1X':(R+'0.wav',R+'big_x_1_2.wav',b1.BIG[2]),'b1N':(R+'0.wav',R+'big_n_1_0.wav',b1.BIG[0])}
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); half=os.uname().machine=='aarch64'; m=load('bfloat16' if half else 'float32'); sr=m.tts_model.sample_rate; who,st,sd,sh=v.split('_'); i,n=map(int,sh.split('of')); L=[(k,s) for s in map(int,sd.split('+')) for k in range(len(SETS[st]))][i-1::n]
    def gen(t,seed,**k): torch.manual_seed(seed); return np.asarray(m.generate(text=t,cfg_value=2.0,inference_timesteps=10,**k),dtype=np.float32).reshape(-1)
    if who in P: ref,pw,pt=P[who]
    else:   # the voice that's on the site now: first a passage of his own with pauses in it, then he carries on from that
        ref='lab/ref/v63.wav' if st!='big' else 'lab/ref/v63big.wav'; q=int(who[2:] or 1); pt={'calm':b1.CALM[1],'live':b1.LIVE[0],'big':b1.BIG[0]}[st]; pw='out/%s_p%d.wav'%(run.split('@')[0].replace('_'+sh,''),i); t0=time.time(); w=gen(b1.TAG['r' if st=='calm' else 'n']+pt,q*100+1,reference_wav_path=ref); sf.write(pw,w,sr); print('sample %.1f s in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
    for k,s in L:
        t0=time.time(); w=gen(SETS[st][k],s*1000+k,reference_wav_path=ref,prompt_wav_path=pw,prompt_text=pt); sf.write('out/%s-%s_%02d_%d.flac'%(who,st,k,s),w,sr); print(k,s,'%.1f s in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
