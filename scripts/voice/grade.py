# How good is a whole call? Right words, a clean stop between sentences, no odd pause inside one, his own voice at his own level, an unhurried pace, and it comes down at the end.
import os,re,numpy as np,scipy.signal as ss
import swf,cutter
from mark import close
from front import front
SR=24000; _x=None
def like(a):
    """how much it sounds like him, 0 to 1"""
    global _x
    import sherpa_onnx as so
    if _x is None: _x=so.SpeakerEmbeddingExtractor(so.SpeakerEmbeddingExtractorConfig(model=os.environ.get('VOICEPRINT','/tmp/pt/spk/m.onnx'),num_threads=int(os.environ.get('EAR_THREADS','2'))))
    x=ss.resample_poly(a,2,3).astype(np.float32); s=_x.create_stream(); s.accept_waveform(16000,x); s.input_finished(); v=np.array(_x.compute(s)); return v/np.linalg.norm(v)
HIM=None
def him():
    global HIM
    if HIM is None: import json; HIM=np.array(json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'him.json'))))
    return HIM
def holes(x,s,e):
    """the longest silence inside a sentence"""
    t,L=cutter.lev(x[int(s*SR):int(e*SR)]); top=np.percentile(L,95); q=np.concatenate([[0],(L<top-32).astype(int),[0]]); r=np.flatnonzero(np.diff(q)).reshape(-1,2); r=[(b-a)*.005 for a,b in r if a>12 and b<len(L)-12]; return max(r or [0.])
LIM={0:(6.0,1.2),1:(6.4,1.5),2:(10.5,2.8)}
def grade(x,seg,mood):
    x=np.asarray(x,np.float32); r=cutter.cut(x,seg); P=r['parts']; n=len(seg); why={}; r['cut']=[]
    why['words']=2.4*max(0,r['bad']-.45)
    b=0.; tones=[]; hs=[]; talk=0.
    for i,(s,e,g,d) in enumerate(P):
        ok=i==n-1 or (g is not None and d<=-31 and g>=.018); r['cut'].append(1 if ok else 0); b+=0 if ok else .55 if n>3 else .9
        if s is None or e is None or e-s<.15: tones.append(None); hs.append(0); continue
        tones.append(cutter.tone(x,s,e)); h=holes(x,s,e); hs.append(round(h,2)); talk+=e-s
        why['long stop']=why.get('long stop',0)+.8*max(0,(g or 0)-.8)
    # does each sentence come down at its end, the way one does when it's finished? (0: yes)
    r['ends']=[]
    for (k,w),(s,e,_,_) in zip(seg,P): z=swf.land(x[int(s*SR):int(e*SR)].astype(float)) if s is not None and e is not None and e-s>.2 else None; r['ends'].append(2. if not z else round(float(min(3.5,close(w,mood,z['end']-z['mid'],z['fall']))),2))
    r['tone']=tones; r['holes']=hs; why['stops']=b; why['pause']=3.5*max(0,max(hs or [0])-.27); a=cutter.tone(x,P[0][0] or 0,P[-1][1] or len(x)/SR); r['mid']=a and a[0]
    m,w=LIM[mood]; why['level']=.75*max(0,abs(a[0]-m)-w) if a else 1.5
    z=tones[-1]; why['end']=.22*max(0,z[2]-z[0]-.6) if z else .3
    let=len(re.sub('[^a-z]','',cutter.plain(' '.join(t for _,t in seg)).lower())); sp=let/max(.5,talk); r['pace']=round(sp,1); why['pace']=.45*max(0,sp-18.6)+.35*max(0,11.5-sp)
    r['like']=round(float(like(x)@him()),3); why['voice']=13*max(0,(.865 if mood<2 else .82)-r['like'])
    s0=int(max(0,(P[0][0] or 0)-.02)*SR); f,y=front(x[s0:].astype(float),seg[0][1]); why['start']=.5 if y else 0.
    t0,_,c0=swf.f0(x); k=int(.02*SR); e0=np.sqrt(np.convolve(x*x,np.ones(k)/k,'same')); e0=e0[(t0*SR).astype(int).clip(0,len(e0)-1)]; q0=e0>e0.max()*.06; r['clear']=round(float(c0[q0].mean()),3) if q0.any() else 0.
    r['v']=8; r['why']={k:round(v,2) for k,v in why.items() if v>.02}; r['s']=round(float(sum(why.values())),2); return r
def again(x,seg,mood,r):
    """his tone in each sentence and how it comes down at the end, once more: hear.py moved where some of them start and stop"""
    x=np.asarray(x,np.float32)
    for i,((k,w),(s,e,_,_)) in enumerate(zip(seg,r['parts'])):
        if s is None or e is None or e-s<.2: continue
        r['tone'][i]=cutter.tone(x,s,e); z=swf.land(x[int(s*SR):int(e*SR)].astype(float)); r['ends'][i]=2. if not z else round(float(min(3.5,close(w,mood,z['end']-z['mid'],z['fall']))),2)
