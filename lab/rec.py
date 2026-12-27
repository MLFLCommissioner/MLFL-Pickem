# Records the announcer. Every take is listened to on the spot (were the words right, does his voice go where it should), and done again when it isn't.
import os,sys,time,json,re,difflib,numpy as np,soundfile as sf,torch,scipy.signal as ss
sys.path.insert(0,'lab'); import vc
from cal import load
CFG=json.load(open('lab/how.json')); T=CFG['target']
def judge(a,L,W):
    """-> (how far off, details). 0 is just right."""
    key,pre,piece,post,mood,plain=L; name=plain and vc.norm(plain) or []; bare=re.sub(r'\{[^}]*\}',' ',piece); bare=bare.replace(plain,' ',1) if plain and bare==piece else bare; want=vc.norm(pre)+vc.norm(bare)+vc.norm(post); got=[w for w,_ in W]
    # words: everything but the name has to be there, in order
    M=difflib.SequenceMatcher(None,want,got,autojunk=False).get_matching_blocks(); hit=sum(b.size for b in M); used={b.b+q for b in M for q in range(b.size)}; extra=[w for i,w in enumerate(got) if i not in used]; miss=len(want)-hit; nm=' '.join(extra); s=4.*miss+(2.5*max(0,len(extra)-len(name)-1) if name else 2.5*len(extra)); d={'miss':miss,'name':nm}
    if name:
        if not extra: s+=2.5
        else: r=difflib.SequenceMatcher(None,''.join(name),nm.replace(' ','')).ratio(); d['near']=round(r,2); s+=0 if r>.45 else .8
    p2=re.sub(r'\{[^}]*\}|@',plain or '',piece); SE,Q=vc.cuts(a,(pre,p2,post),W)
    if SE is None or SE[1]-SE[0]<.15: return s+9,dict(d,se=None)
    if pre: SE=(vc.clean(a,SE[0],(vc.norm(p2) or ['x'])[0]),SE[1])
    x,f=vc.f0(a); t=vc.tune(a,SE[0],SE[1],x,f); d.update(se=[round(SE[0],3),round(SE[1],3)],q=[round(z,3) for z in Q],t=t and [round(z,1) for z in t]); s+=25*max(0,max(Q)-.03)
    n=len(re.sub(r'[^a-z]','',p2.lower())); r=(SE[1]-SE[0])/max(4,n); d['r']=round(r,3); s+=5*max(0,abs(np.log(r/T['rate']))-.45)
    if t is None: return s+3,d
    g=T[mood]; end=not post
    s+=.5*max(0,abs(t[1]-g['mid'])-g['room'])
    if mood=='calm': s+=(.55*max(0,(t[2]-t[1])+g['fall']) if end else .5*max(0,(t[1]-6)-t[2])+.6*max(0,t[2]-(t[1]+3.5)))+.3*max(0,t[3]-t[1]-7)
    else: s+=.35*max(0,(t[1]-10)-t[2])
    # the piece by itself: nothing of the words next to it, nothing missing
    w=vc.norm(p2); c=np.concatenate([np.zeros(4800,np.float32),a[int(SE[0]*vc.SR):int(SE[1]*vc.SR)],np.zeros(9600,np.float32)]); one=vc.norm(vc.hear(c)[0]); r2=difflib.SequenceMatcher(None,' '.join(w),' '.join(one)).ratio(); d['one']=' '.join(one); d['r2']=round(r2,2); nb=(vc.norm(pre)[-1:]+vc.norm(post)[:1])
    if key[:2] in ('dd','dm') and one!=w: s+=1.1   # "third and sixth"
    if len(w)>1:
        if len(one)>len(w)+(len(name)>0) or one and (one[0] in nb[:1] and one[0]!=w[0] or one[-1] in nb[-1:] and one[-1]!=w[-1]): s+=1.3
        elif r2<(.55 if name else .72): s+=1.1
        elif one and pre and w[0][0] in 'aeiou' and one[0]!=w[0] and one[0][0] not in 'aeiouh': s+=1.1; d['left']=1   # a bit of the word before is still on it ("soft left guard")
    pk=float(np.abs(a).max()); s+=3*(pk>.995)+3*(pk<.02); return s,d
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); A=json.load(open('lab/all.json')); P=v[0] if v[0].isalpha() else ''; sh,n=map(int,v[len(P):].split('of')); only=set(json.load(open('lab/redo.json'))) if P=='R' else None; pick=[L for L in A if not P or (P=='A' and L[0][:2]!='n|') or (P=='B' and L[0][:2]=='n|') or (P=='R' and L[0] in only)]; mine=[L for i,L in enumerate(pick) if i%n==sh-1]; t0=time.time(); m=load(CFG.get('dtype','float32')); sr=m.tts_model.sample_rate; print('%d lines, ready in %.0f s'%(len(mine),time.time()-t0),flush=True); os.makedirs('out',exist_ok=True); R=[]; tk=0; aud=0; LIM=CFG.get('minutes',330)*60; PC={k:m.tts_model.build_prompt_cache(prompt_text=CFG[k]['text'],prompt_wav_path=CFG[k]['prompt'],reference_wav_path=CFG[k]['ref']) for k in ('calm','big')}
    for i,L in enumerate(mine):
        key,pres,piece,post,mood,plain=L; pres=pres.split('||'); best=None
        for take in range(CFG.get('takes',3) if time.time()-t0<LIM*.86 else 1):
            pre=pres[take%len(pres)]; text=' '.join(x for x in (pre,piece,post) if x)   # some are tried two ways
            torch.manual_seed((abs(hash_(key))+(take+(20 if P=='R' else 0))*7919)%2**31)
            try: w=next(m.tts_model._generate_with_prompt_cache(target_text=text,prompt_cache=PC[mood],inference_timesteps=CFG['steps'],cfg_value=CFG[mood]['cfg'],retry_badcase=True))[0].float().numpy().reshape(-1)
            except Exception as e: print('!!',key,repr(e)[:120],flush=True); continue
            a=ss.resample_poly(w,vc.SR,sr).astype(np.float32) if sr!=vc.SR else w; tk+=1; aud+=len(a)/vc.SR; tx,W=vc.hear(a); s,d=judge(a,[key,pre,piece,post,mood,plain],W)
            if best is None or s<best[0]: best=(s,a,tx,d,take)
            if s<=CFG['ok']: break
        if best is None: continue
        s,a,tx,d,take=best; f='%05d'%(A.index(L)); sf.write('out/%s.flac'%f,np.clip(a,-1,1),vc.SR,subtype='PCM_16'); R.append(dict(d,k=key,f=f,s=round(s,2),take=take,tx=tx,m=mood))
        if i%10==9 or i==len(mine)-1: json.dump(R,open('out/rec-%s%03d.json'%(P,sh),'w')); print('%d/%d  %.0f s of audio, %d takes, %.0f min'%(i+1,len(mine),aud,tk,(time.time()-t0)/60),flush=True)
        if time.time()-t0>LIM: print('out of time',flush=True); break
def hash_(s):
    h=2166136261
    for c in s.encode(): h=((h^c)*16777619)&0xffffffff
    return h
