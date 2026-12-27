# Records the announcer, one short phrase at a time. Every take is listened to on the spot: were the words right, was he rushing, and does a finished sentence come down at the end?
# If not, he says it again; the best take is kept.   say-<list>_<i>of<n>   (lists are in lab/say_<list>.json, the phrases in lab/bank.json)
import os,re,sys,time,json,difflib,numpy as np,soundfile as sf,scipy.signal as ss
sys.path.insert(0,'lab'); import vc
SR=24000
def level(a,sr=SR,w=.015): n=int(w*sr); h=int(.005*sr); c=np.cumsum(np.concatenate([[0],np.asarray(a,float)**2])); i=np.arange(0,len(a)-n,h); return i/sr+w/2,10*np.log10((c[i+n]-c[i])/n+1e-12)
def span(a):   # where he starts and stops
    t,L=level(a); top=np.percentile(L,96); k=np.where(L>top-32)[0]; return (max(0,t[k[0]]-.02),min(len(a)/SR,t[k[-1]]+.05)) if len(k) else (0,len(a)/SR)
def pitch(a):   # semitones over 100 Hz every 10 ms; sudden octave jumps (a creaky voice does that to the reading) are folded back
    t,f=vc.f0(a,60,430); ok=~np.isnan(f); t,f=t[ok],f[ok].copy()
    if len(f)<6: return t,f
    m=np.median(f)
    for i in range(len(f)):
        while f[i]-m>10: f[i]-=12
        while f[i]-m<-11: f[i]+=12
    return t,f
sim=lambda a,b:difflib.SequenceMatcher(None,a,b).ratio()
def judge(a,text,name,mood,T):
    """-> how far off it is (0 is just right), and why"""
    s,e=span(a); c=a[int(s*SR):int(e*SR)]; pad=np.zeros(int(.35*SR),np.float32); tx,W=vc.hear(np.concatenate([pad,c,pad])); got=[w for w,_ in W]; d={'said':tx,'len':round(e-s,2)}
    if name: want=vc.norm(re.sub(r'\{[^}]*\}|@','@ ',text.replace(name,'@',1) if '@' not in text else text).replace('@',' xname ')); 
    else: want=vc.norm(text)
    if name:
        i=want.index('xname'); A,Z=want[:i],want[i+1:]; g=got; bad=0
        for w in A:
            if g and sim(w,g[0])>.7: g=g[1:]
            else: bad+=1
        h=g[:len(g)-len(Z)] if Z else g
        for w,x in zip(Z,g[len(g)-len(Z):] if Z and len(g)>=len(Z) else ['']*len(Z)): bad+=sim(w,x)<=.7
        n=''.join(h); p=re.sub('[^a-z]','',name.lower()); r=sim(p,n) if n else 0; d['near']=round(r,2); p0=2.2*bad+(3 if not n else .9*max(0,.5-r)/.5+.8*max(0,len(h)-len(vc.norm(name))-1))
    else: r=difflib.SequenceMatcher(None,want,got,autojunk=False); hit=sum(b.size for b in r.get_matching_blocks()); p0=2.2*(len(want)-hit)+1.6*max(0,len(got)-hit)
    # a last "s" and the like that the listener can't be sure of
    if p0 and not name and sim(' '.join(want),' '.join(got))>.93: p0=.5
    let=len(re.sub('[^a-z]','',(name and text.replace('@',name) or text).lower())); rate=(e-s-.05)/max(5,let+1.5); d['rate']=round(rate,3); p1=14*max(0,np.log(T['rate'][0]/rate))+5*max(0,np.log(rate/T['rate'][1]))
    t,f=pitch(c); p2=p3=0
    if len(f)>=8:
        m=float(np.median(f)); g=T['mid'][mood]; p2=.35*max(0,abs(m-g)-T['room'][mood]); z=float(np.median(f[t>=t[-1]-.08])); h=float(np.percentile(f[t>=t[-1]-.45],92)); D=e-s-t[-1]; d.update(mid=round(m,1),end=round(z,1),top=round(h,1),tail=round(D,2)); fin=text.rstrip()[-1] in '.!' and not text.endswith('...')
        if fin: p3=.4*max(0,(z-m)-T['fall'][mood])
        elif text.endswith(','): p3=.25*max(0,(z-m)-4)+.25*max(0,(m-z)-8)
    else: d['mid']=None; p2=.4
    pk=float(np.abs(a).max()); p4=2*(pk>.995)+3*(pk<.03); d['p']=[round(float(x),2) for x in (p0,p1,p2,p3,p4)]; return float(p0+p1+p2+p3+p4),d,(s,e)
def h32(s):
    h=2166136261
    for c in s.encode(): h=((h^c)*16777619)&0xffffffff
    return h
def go(run,v):
    import torch; from cal import load
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); C=json.load(open('lab/say_cfg.json')); B=json.load(open('lab/bank.json')); ls,sh=v.rsplit('_',1); i,n=map(int,sh.split('of')); J=json.load(open('lab/say_%s.json'%ls)); mine=J['ids'][i-1::n]; t0=time.time(); m=load('bfloat16' if os.uname().machine=='aarch64' else 'float32'); sr=m.tts_model.sample_rate; PC=[m.tts_model.build_prompt_cache(prompt_text=p['text'],prompt_wav_path=p['wav'],reference_wav_path=p['ref']) for p in C['prompts']]; print('%d phrases, ready in %.0f s'%(len(mine),time.time()-t0),flush=True)
    R=[];tk=0;au=0;LIM=C.get('minutes',335)*60; os.makedirs('out',exist_ok=True)
    for q,k in enumerate(mine):
        key,text,mood,slot,name=B[k][:5]; best=None; need=J.get('good',1); ok=0; mx=J.get('takes',4) if time.time()-t0<LIM*.88 else 1
        for take in range(mx):
            pr=C['use'][mood][take%len(C['use'][mood])]; torch.manual_seed((h32(key)+(take+J.get('seed',0))*7919)%2**31); t1=time.time()
            try: w=next(m.tts_model._generate_with_prompt_cache(target_text=text,prompt_cache=PC[pr],inference_timesteps=C.get('steps',10),cfg_value=C.get('cfg',2.0),retry_badcase=True))[0].float().numpy().reshape(-1)
            except Exception as x: print('!!',key,repr(x)[:120],flush=True); continue
            a=ss.resample_poly(w,SR,sr).astype(np.float32) if sr!=SR else w.astype(np.float32); s,d,(b,e)=judge(a,re.sub(r'\{[^}]*\}','@',text) if name and '{' in text else text,name,mood,C); tk+=1; au+=len(a)/SR; ok+=s<=C['ok']
            if best is None or s<best[0]: best=(s,w[int(max(0,b-.06)*sr):int((e+.12)*sr)],d,take)
            if ok>=need: break
        if best is None: continue
        s,w,d,take=best; f='%05d'%k; sf.write('out/%s.flac'%f,np.clip(w,-1,1),sr,subtype='PCM_16'); R.append(dict(d,k=key,i=k,s=round(s,2),take=take,n=tk))
        if q%10==9 or q==len(mine)-1: json.dump(R,open('out/say-%s-%03d.json'%(ls,i),'w')); print('%d/%d  %d takes, %.0f s of audio, %.0f min, good %.0f%%'%(q+1,len(mine),tk,au,(time.time()-t0)/60,100*np.mean([r['s']<=C['ok'] for r in R])),flush=True)
        if time.time()-t0>LIM: print('out of time',flush=True); break
