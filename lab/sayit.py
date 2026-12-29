# Records the announcer, one short phrase at a time. Every take is listened to on the spot: were the words right, was he rushing, and does a finished sentence come down at the end?
# If not, he says it again; the best take is kept.   say-<list>_<i>of<n>   (lists are in lab/say_<list>.json, the phrases in lab/bank.json)
import os,re,sys,time,json,difflib,numpy as np,soundfile as sf,scipy.signal as ss
sys.path.insert(0,'lab'); import vc,swf,tee
from front import front
SR=24000
def level(a,sr=SR,w=.015): n=int(w*sr); h=int(.005*sr); c=np.cumsum(np.concatenate([[0],np.asarray(a,float)**2])); i=np.arange(0,len(a)-n,h); return i/sr+w/2,10*np.log10((c[i+n]-c[i])/n+1e-12)
def span(a):   # where he starts and stops
    t,L=level(a); top=np.percentile(L,96); k=np.where(L>top-32)[0]; return (max(0,t[k[0]]-.02),min(len(a)/SR,t[k[-1]]+.05)) if len(k) else (0,len(a)/SR)
sim=lambda a,b:difflib.SequenceMatcher(None,a,b).ratio()
JOIN=(('hand off','handoff'),('touch down','touchdown'),('touch back','touchback'),('kick off','kickoff'),('mid field','midfield'),('first and gold','first and goal'),('line of',"line of"),('to nothing','nothing'))
def words(t):
    x=' '.join(vc.norm(t))
    for a,b in JOIN: x=x.replace(a,b)
    return x.split()
def bones(w):   # just the sounds that carry a name: "Achane" and "a chan" come out the same
    w=re.sub('[^a-z]','',w.lower()); w=re.sub('ph','f',w); w=re.sub('ck|q|c(?=[aoukrl]|$)|x','k',w); w=re.sub('gh(?=t|$)','',w); w=re.sub('sch|tch|ch','C',w); w=re.sub('sh|ti(?=on)','S',w); w=re.sub('th','T',w); w=re.sub('c|z','s',w); w=re.sub('dg|j|g(?=[ei])','J',w); w=re.sub('wh','w',w); w=re.sub('[aeiouyhw]','',w); return re.sub(r'(.)\1+',r'\1',w)
def alike(a,b):
    p,q=bones(a),bones(b); k=sim(p,q) if len(p)>1 and len(q)>1 else 0; return max(sim(re.sub('[^a-z]','',a.lower()),re.sub('[^a-z]','',b.lower())),.94*k)
def judge(a,text,name,mood,T):
    """-> how far off it is (0 is just right), and why"""
    s,e=span(a); c=a[int(s*SR):int(e*SR)]; pad=np.zeros(int(.35*SR),np.float32); tx,W=vc.hear(np.concatenate([pad,c,pad])); got=words(' '.join(w for w,_ in W)); d={'said':tx,'len':round(e-s,2)}
    hard='@' in text
    if name: want=words(re.sub(r'@','@ ',text.replace(name,'@',1) if not hard else text).replace('@',' xname '))
    else: want=words(text)
    if name:
        i=want.index('xname'); A,Z=want[:i],want[i+1:]; g=got; bad=0
        for w in A:
            if g and sim(w,g[0])>.7: g=g[1:]
            else: bad+=1
        h=g[:len(g)-len(Z)] if Z else g
        for w,x in zip(Z,g[len(g)-len(Z):] if Z and len(g)>=len(Z) else ['']*len(Z)): bad+=sim(w,x)<=.7
        n=''.join(h); r=alike(name,n) if n else 0; d['near']=round(r,2); p0=2.2*bad+(3 if not n else (1.2 if hard else 2.6)*max(0,(.5 if hard else .72)-r)/.5+.8*max(0,len(h)-len(vc.norm(name))-1))
    else: r=difflib.SequenceMatcher(None,want,got,autojunk=False); hit=sum(b.size for b in r.get_matching_blocks()); p0=2.2*(len(want)-hit)+1.6*max(0,len(got)-hit)
    # a last "s" and the like that the listener can't be sure of
    if p0 and not name and sim(' '.join(want),' '.join(got))>.93: p0=.5
    let=len(re.sub('[^a-z]','',(name and text.replace('@',name) or text).lower())); rate=(e-s-.05)/max(5,let+1.5); d['rate']=round(rate,3); lo,hi=T['rate'][mood]; p1=12*max(0,np.log(lo/rate))+5*max(0,np.log(rate/hi)); p2=p3=p5=0.
    # a hole in the middle of a phrase (a comma may breathe a little)
    t,L=level(c); q=L<np.percentile(L,96)-30; r=np.flatnonzero(np.diff(np.concatenate([[0],q.astype(int),[0]]))).reshape(-1,2); r=[(v-u)*.005 for u,v in r if u>8 and v<len(L)-8]; g=max(r or [0]); d['hole']=round(g,2); co=re.search(r'[,.!?].*\w',text); p5=(6 if co else 12)*max(0,g-(.34 if co else .17))+(6*max(0,W[0][1]-.35-.2) if len(W) else 0)   # (and nothing in front: "fr… from their own thirteen")
    z=swf.land(c)
    if z:
        x=z['end']-z['mid']; d.update(mid=round(z['mid'],1),end=round(x,1),fall=round(z['fall'],1)); p2=(2.2 if mood==0 else .6)*max(0,abs(z['mid']-(5.,8.8,14.6)[mood])-(1.6 if mood==0 else 2.2));   # (up to that much gets evened out afterwards) the calm lines all sit at the same level: a score shouldn't suddenly sound excited
        fin=text.rstrip()[-1] in '.!' and not text.endswith('...')
        if fin:   # a finished sentence has to come down at the end, not stay level (a word that ends without his voice, like "six", can only show part of it)
            if re.search(r'(six|eight|it|up|out|back|short|left|right|snap|flag|kick|stop)[.!]$',text.strip(),re.I): p3=min(3,.75*max(0,x+1.2)+.35*max(0,2.8-z['fall']))
            else: p3=min(3.5,.75*max(0,x+(2.9,3.2,3.9)[mood])+.35*max(0,4.5-z['fall']))
            p3+=.32*max(0,-x-(7.5,8.5,9.)[mood])+.2*max(0,z['fall']-(11.,12.,13.)[mood])   # and not drop like a stone either
        elif text.endswith(','): p3=.25*max(0,x-2.5)+.25*max(0,-x-4.5)
        else: p3=.2*max(0,abs(x)-4)
    else: d['mid']=None; p2=1.3   # no clear pitch anywhere: not a take to keep if there's a better one
    p6=0.
    if re.search(r'(twenty|thirty|forty|seventy|eighty|ninety)',text,re.I): d['tee']=tee.tee(c,[(w,x-.35) for w,x in W]); p6=.7*max(0,d['tee']-.7)   # "thirdy", not "thir-tee"
    p7=0.
    if re.match(r"(Touchdown|First down|Fumble|Two points for the|It's caught by|The .* have it|The .* win it).*!$",text) and len(W)>1:   # the name at the end gets its full say: long enough, and not trailing off
        nm=re.sub(r'^.*?, |^.* by |^.* for ','',text); k=max(1,len(vc.norm(re.sub(r'@',' x ',nm)))); s0=W[-min(k,len(W)-1)][1]-.35; T0,F0,C0=swf.f0(c); LL=level(c)[1]; tp=np.percentile(LL,97); e0=LL[np.clip((T0/.005).astype(int),0,len(LL)-1)]-tp; vv=(C0>.5)&(T0>=s0-.03); lv=float(np.percentile(e0[vv],70)) if vv.sum()>3 else -20.; dn=e-s-s0; d['nm']=[round(lv,1),round(dn,2)]; p7=.14*max(0,-8.5-lv)+2.2*max(0,.55-dn)
    p8=0.
    if mood==0:   # a husky take in between clear ones sounds like somebody else
        t0,_,c0=swf.f0(c); n0=int(.02*SR); e0=np.sqrt(np.convolve(c*c,np.ones(n0)/n0,'same')); e0=e0[(t0*SR).astype(int).clip(0,len(e0)-1)]; q0=e0>e0.max()*.06; w0=re.sub('[^a-z]','',re.sub(r'\{([^}]*)\}',lambda m:m[1],name and text.replace('@',name) or text).lower()); d['clear']=round(float(c0[q0].mean())-(.581-.546*len(re.findall('th|sh|ch|[sftkpxhcq]',w0))/max(1,len(w0))+.002*len(text)),2) if q0.any() else -.5; p8=9*max(0,-d['clear']-.09)
    pk=float(np.abs(a).max()); p4=3*(pk<.03); d['p']=[round(float(x),2) for x in (p0,p1,p2,p3,p4,p5,p6+p7+p8)]; return float(p0+p1+p2+p3+p4+p5+p6+p7+p8),d,(s,e)
def after(a,pre):   # said with something in front of it: where the phrase itself starts, or None when there's no gap to cut at
    _,W=vc.hear(a); w=words(pre); got=[x for x,_ in W]; n=len(vc.norm(pre)); best=None
    for k in range(max(1,n-2),min(len(W),n+3)):
        r=difflib.SequenceMatcher(None,' '.join(vc.norm(pre)),' '.join(got[:k])).ratio()
        if best is None or r>best[0]: best=(r,k)
    if not best or best[0]<.7: return None
    x,y=W[best[1]-1][1]+.06,W[best[1]][1]+.12; t,L=level(a); q=np.where((t>=x)&(t<=y))[0]
    if len(q)<3: return None
    top=np.percentile(L,96); j=q[np.argmin(L[q])]
    if L[j]>top-24: return None
    e=j
    while e+1<len(L) and L[e+1]<top-30 and t[e+1]<y: e+=1
    return max(0.,float(t[e])-.03)
def h32(s):
    h=2166136261
    for c in s.encode(): h=((h^c)*16777619)&0xffffffff
    return h
def go(run,v):
    import torch; from cal import load
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); C=json.load(open('lab/say_cfg.json')); B=json.load(open('lab/bank.json')); ls,sh=v.rsplit('_',1); i,n=map(int,sh.split('of')); J=json.load(open('lab/say_%s.json'%ls)); mine=J['ids'][i-1::n]; two=set(J['ids'][:J.get('twice',0)]); t0=time.time(); m=load('bfloat16' if os.uname().machine=='aarch64' else 'float32'); sr=m.tts_model.sample_rate; PC=[m.tts_model.build_prompt_cache(prompt_text=p['text'],prompt_wav_path=p['wav'],reference_wav_path=p['ref']) for p in C['prompts']]; print('%d phrases, ready in %.0f s'%(len(mine),time.time()-t0),flush=True)
    R=[];tk=0;au=0;U=J.get('until',1); LIM=min(C.get('minutes',335)*60,max(600,(U if U>1 else C.get('until',9e12))-t0)) if U else C.get('minutes',335)*60; os.makedirs('out',exist_ok=True)
    for q,k in enumerate(mine):
        key,text,mood,slot,name,y=B[k][:6]; y=y or text; ys=y.split('||'); best=None; need=2 if k in two else J.get('good',1); ok=0; mx=J.get('takes',4) if time.time()-t0<LIM*.88 else 1; lead=(J.get('pre') or {}).get(str(k),'')
        for take in range(mx):
            pr=C['use'][mood][take%len(C['use'][mood])]; torch.manual_seed((h32(key)+(take+J.get('seed',0)+(40 if lead else 0))*7919)%2**31); t1=time.time()
            try: w=next(m.tts_model._generate_with_prompt_cache(target_text=(lead+' '+ys[take%len(ys)]).strip(),prompt_cache=PC[pr],inference_timesteps=C.get('steps',10),cfg_value=C.get('cfg',2.0),retry_badcase=True))[0].float().numpy().reshape(-1)
            except Exception as x: print('!!',key,repr(x)[:120],flush=True); continue
            a=ss.resample_poly(w,SR,sr).astype(np.float32) if sr!=SR else w.astype(np.float32)
            if lead:
                x=after(a,lead); tk+=1
                if x is None: continue
                a=a[int(x*SR):]; w=w[int(x*sr):]
            u,z=span(a); f,why=front(a[int(u*SR):int(z*SR)].astype(float),text)   # something stuck to the front?
            if lead and f>.012: a=a[int((u+f-.004)*SR):]; w=w[int((u+f-.004)*sr):]
            s,d,(b,e)=judge(a,re.sub(r'\{[^}]*\}','@',text) if name and '{' in text else text,name,mood,C); tk+=1; au+=len(a)/SR; ok+=s<=C['ok']
            if why: s+=1.3 if lead else .7; d['front']=why
            if best is None or s<best[0]: best=(s,w[int(max(0,b-.06)*sr):int((e+.12)*sr)],d,take)
            if ok>=need: break
        if best is None: continue
        s,w,d,take=best; f='%05d'%k; sf.write('out/%s.flac'%f,w*min(1.,.97/max(1e-6,float(np.abs(w).max()))),sr,subtype='PCM_16'); R.append(dict(d,k=key,i=k,y=y,s=round(s,2),take=take,n=tk))
        json.dump(R,open('out/say-%s-%03d.json'%(ls,i),'w'))
        if q%10==9 or q==len(mine)-1: print('%d/%d  %d takes, %.0f s of audio, %.0f min, good %.0f%%'%(q+1,len(mine),tk,au,(time.time()-t0)/60,100*np.mean([r['s']<=C['ok'] for r in R])),flush=True)
        if time.time()-t0>LIM: print('out of time',flush=True); break
