# Evens out every recording and makes the files the site plays: what every game needs (in two parts) and one file for each team.   packs2.py <out> <folders with recordings, later ones win when they're better>
import os,sys,json,struct,glob,re,numpy as np,soundfile as sf,scipy.signal as ss,lameenc
from concurrent.futures import ProcessPoolExecutor
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from mark import mark,close; import swf; from pitch import move; from mend import mend
SR=24000; LEV={0:.135,1:.15,2:.17}
def level(x,w=.015): n=int(w*SR); h=int(.005*SR); c=np.cumsum(np.concatenate([[0],x**2])); i=np.arange(0,len(x)-n,h); return i/SR+w/2,10*np.log10((c[i+n]-c[i])/n+1e-12)
def pace(x,k):   # k<1 slower, k>1 faster, same pitch (small steps only): pieces of the voice are overlapped where they match best
    n=int(.036*SR); h=n//2; w=np.hanning(n+1)[:n]; m=int(.009*SR); T=int((len(x)-n)/(h*k)); 
    if T<3 or abs(k-1)<.02: return x
    o=np.zeros(T*h+n); g=np.zeros(T*h+n)+1e-9; x=np.pad(x,(m,n+2*m)); p=0
    for i in range(T):
        t=int(i*h*k)
        if i:
            r=x[p+m+h:p+m+h+n]; a=max(0,t-m); S=x[a+m:a+m+n+2*m]; c=np.correlate(S[:n+2*m-1],r[:n],'valid') if len(r)>=n else np.zeros(1); e=np.convolve(S[:n+2*m-1]**2,np.ones(n),'valid'); j=int(np.argmax(c/np.sqrt(e+1e-9))); t=a+j
        y=x[t+m:t+m+n]; o[i*h:i*h+n]+=y*w; g[i*h:i*h+n]+=w; p=t
    return o/np.maximum(g,.3)
HP=ss.butter(4,4000,'high',fs=SR,output='sos'); FR=lambda x,w=.01:(lambda n,h,c:(lambda i:10*np.log10((c[i+n]-c[i])/n+1e-12))(np.arange(0,len(x)-n,h)))(int(w*SR),60,np.cumsum(np.concatenate([[0],x**2])))
def soft(x):   # an "s" or a hard "t" shouldn't jump out: what's above 4 kHz is held in when it gets louder than the voice around it
    h=ss.sosfiltfilt(HP,x); n=int(.006*SR); L=FR(x); top=10**(np.percentile(L,96)/20); e=np.sqrt(np.convolve(h*h,np.ones(n)/n,'same')+1e-14); th=top*10**(-11/20); g=np.minimum(1,th/e)**.62; k=int(.004*SR); g=np.convolve(np.pad(g,k,'edge'),np.ones(2*k+1)/(2*k+1),'valid'); return x-h+h*g
def start(x,text):   # a phrase that starts with a leftover hiss: gone, or as quiet as an "f" or a "th" really is
    L=FR(x); top=np.percentile(L,96); L=L-top; H=FR(ss.sosfilt(HP,x))-FR(x); v=(L>-15)&(H<-9); on=next((i for i in range(len(L)-8) if v[i:i+8].all()),None)
    if not on: return x
    w=re.sub(r'\{([^}]*)\}',lambda m:{'TH':'th','DH':'th','F':'f','HH':'h','S':'s','SH':'sh','T':'t','CH':'ch','JH':'j','K':'k','P':'p','Z':'s'}.get(m[1].split()[0],'n'),text).strip().lower(); s0='th' if w[:2]=='th' else 'ch' if w[:2] in('ch','sh') else w[0]
    hs=[i for i in range(on) if H[i]>-7 and L[i]>-34]
    if not hs: return x
    lo=max(L[i] for i in hs); most={'th':.075,'f':.09,'h':.05,'s':.17,'t':.12,'j':.12,'ch':.15,'k':.1,'p':.09,'c':.1,'q':.1}.get(s0,.012); a=max(0,on-int(most/.0025)) if on-hs[0]>most/.0025+4 and len(hs)*.0025>most*.8 else 0; y=x[a*60:].copy(); q=(on-a)*60; aim={'th':-15,'f':-13,'h':-15}.get(s0,None if s0 in('s','t','j','ch','k','p','c','q') else -24)
    if aim is not None and lo>aim and q>0: g=np.full(len(y),1.); r=min(q,int(.012*SR)); g[:q]=10**((aim-lo)/20); g[q-r:q]=np.linspace(10**((aim-lo)/20),1,r); y*=g
    return y
def finish(x,text,big=False):   # how a phrase ends: a last "t", "p" or "k" is barely let go, and a last "s" doesn't hiss on ("eight", "yards", "six"), the way people really talk
    w=re.sub(r"[^a-z']",'',re.sub(r'\{([^}]*)\}',lambda m:'n'+{'T':'t','P':'p','K':'k','S':'ss','Z':'z','F':'f','D':'d'}.get(re.sub(r'\d','',m[1].split()[-1]),'n'),text).lower().split()[-1]); L=FR(x); L=L-np.percentile(L,96); H=FR(ss.sosfilt(HP,x)); H=H-np.percentile(FR(x),96)-L; v=(L>-22)&(H<-8); r=np.flatnonzero(np.convolve(v,np.ones(5),'valid')>=5)
    if not len(r) or w in('s',): return x
    e=int(r[-1])+4; n=len(L); g=np.ones(len(x)); at=lambda i:min(len(x)-1,i*60+60)
    if re.search(r'(s|x|ce|z)$',w):
        voiceless=bool(re.search(r'(x|ss|ce|[tpkf]e?s)$',w)) or w in('us','this','his','yes','plus','thomas'); hs=[i for i in range(e,n) if H[i]>-7 and L[i]>-36]
        if len(hs)>6:
            a,b=hs[0],hs[-1]; lv=float(np.percentile(L[a:b+1],80)); aim=(-10. if voiceless else -14.)+(3. if big else 0); most=(.17 if voiceless else .125)+(.07 if big else 0); k=10**(min(0.,aim-lv)/20); i0,i1=at(a)-60,at(b); m=int(.012*SR); g[i0:]=k; q=max(0,i0-m); g[q:i0]=np.linspace(1,k,i0-q)
            if (b-a)*.0025>most: f0=min(len(x)-2,i0+int(most*.55*SR)); f1=max(f0+1,min(len(x),i0+int((most+.045)*SR))); g[f0:f1]*=np.cos(np.linspace(0,np.pi/2,f1-f0))**1.5; g[f1:]=0; x=(x*g)[:f1+int(.01*SR)]; return x
    elif re.search(r'(t|p|k|ck|ke|te|pe|ght)$',w):
        gap=next((i for i in range(e,n-6) if (L[i:i+6]<-27).all()),None)
        if gap is not None:
            u=next((i for i in range(gap+4,n) if L[i]>-30),None)
            if u is not None:
                pk=float(L[u:].max()); k=10**(min(0.,-25-pk)/20); i0=max(0,at(u)-150); g[i0:]=k; f0=min(len(x)-2,i0+int(.022*SR)); f1=max(f0+1,min(len(x),f0+int(.05*SR))); g[f0:f1]*=np.cos(np.linspace(0,np.pi/2,f1-f0))**1.5; g[f1:]=0; x=(x*g)[:f1+int(.01*SR)]; return x
        else:
            hs=[i for i in range(e,n) if H[i]>-9 and L[i]>-34]
            if len(hs)>4: a=hs[0]; pk=float(L[a:].max()); k=10**(min(0.,-20-pk)/20); i0=at(a)-60; m=int(.006*SR); g[i0:]=k; q=max(0,i0-m); g[q:i0]=np.linspace(1,k,i0-q)
    return x*g
NAME=re.compile(r"(Touchdown|First down|Fumble|Two points for the|It's caught by|The .* have it|The .* win it).*!$")
SHUT=re.compile(r'(six|eight|it|up|out|back|short|left|right|snap|flag|kick|stop)[.!]$',re.I)
def want(text,mood):   # the level he talks at: the same from line to line, a touch higher where a sentence starts and a touch lower where it's finishing
    t=text.strip(); return (5.,8.9,14.6)[mood] if mood else 5.+(.15 if t[0].isupper() or t[0]=='{' else 0)+(.15 if t.endswith(',') else -.1)
def look(x):
    t,f,c=swf.f0(x); n=int(.02*SR); e=np.sqrt(np.convolve(x*x,np.ones(n)/n,'same')); E=e[(t*SR).astype(int).clip(0,len(e)-1)]; ok=(c>.55)&(E>E.max()*.025); loud=E>E.max()*.06; return t,f,c,E,ok,float(c[loud].mean()) if loud.any() else 0.
def voiced(f,c,E):   # where his voice is on: from the sure spots outward as long as the pitch goes on smoothly, and over a flicker in the middle of a word
    f=f.copy(); v=(c>.5)&(E>E.max()*.015); u=(c>.18)&(E>E.max()*.02)
    for r in (range(1,len(f)),range(len(f)-2,-1,-1)):
        for i in r:
            j=i-1 if r.step>0 else i+1
            if not v[i] and u[i] and v[j] and abs(f[i]-f[j])<1.3: v[i]=True
    i=np.flatnonzero(v)
    for a,b in zip(i[:-1],i[1:]):
        if 1<b-a<=4 and abs(f[a]-f[b])<3: f[a:b+1]=np.linspace(f[a],f[b],b-a+1); v[a:b]=True
    return f,v
def even(x,text,mood):
    """One tone from line to line, and an ending that comes down like a person's: his pitch is moved a little where it's off (never the size of his voice).
    Every version is measured again; it's only used when it came out closer and his voice stayed as clear as it was."""
    t,f,c,E,ok,cl=look(x)
    if ok.sum()<8: return x
    f,v=voiced(f,c,E)
    T=t[ok]; F=f[ok]; z=T>=T[-1]-.08; ramp=lambda y:(lambda q:q*q*(3-2*q))(np.clip((y-(T[-1]-.42))/.34,0,1)); q=ramp(T); w=text.strip(); W=want(text,mood)
    def off(F,T,cl1): m=float(np.median(F)); h=F[T>=T[-1]-.5]; en=float(np.median(F[T>=T[-1]-.08])); return abs(m-W)+close(text,mood,en-m,float(np.percentile(h,95))-en)+5*max(0,cl-cl1-.03)
    best=(off(F,T,cl),x); K=np.arange(-26,27,2)/10; k=float(min(K,key=lambda k:(lambda G:.4*abs(np.median(G)-max(min(np.median(G),W+1.8),W-1.8))+close(text,mood,float(np.median(G[z])-np.median(G)),float(np.percentile(G[T>=T[-1]-.5],95)-np.median(G[z]))))(F+k*q)+.2*abs(k)))
    if swf.rough(x,t,E,T[-1],SR)>=.06: k=0.   # it dies out low and rough: that's down already
    for k in {0.,k}:
        d=W-float(np.median(F+k*q)); d=0. if abs(d)<.2 else max(-1.8,min(1.8,d))
        if not d and not k: continue
        y=move(x,SR,t,f,v,d+k*ramp(t)); t1,f1,c1,E1,ok1,cl1=look(y); g=ok&(c1>.25)&(np.abs(f1-f-d-k*ramp(t))<2.5)   # read at the same moments as before
        if g.sum()<max(6,.75*ok.sum()) or not (g&(t>=T[-1]-.1)).any(): continue
        s=off(f1[g],t[g],cl1)+.1+.04*abs(d)+.08*abs(k)
        if s<best[0]: best=(s,y)
    return best[1]
def clarity(x,text):   # how clear his voice is against what the words allow (the same sum the recorder uses)
    c=look(x)[5]; w=re.sub('[^a-z]','',re.sub(r'\{([^}]*)\}',lambda m:m[1],text).lower()); return c-(.581-.546*len(re.findall('th|sh|ch|[sftkpxhcq]',w))/max(1,len(w))+.002*len(text))
_X=None
def voiceprint(x):   # who's talking, as a list of numbers (None without the program for it)
    global _X
    if _X is None:
        f=os.environ.get('VOICEPRINT','')
        if not os.path.exists(f): return None
        import sherpa_onnx as so; _X=so.SpeakerEmbeddingExtractor(so.SpeakerEmbeddingExtractorConfig(model=f,num_threads=1))
    q=_X.create_stream(); q.accept_waveform(16000,np.asarray(ss.resample_poly(x,2,3),np.float32)); q.input_finished(); v=np.array(_X.compute(q),np.float32); return v/max(1e-9,float(np.linalg.norm(v)))
def check(j):   # every take measured the same way, whenever it was recorded: his level, how it ends, what it costs when it's huskier than the rest, and his voice print
    try: a,sr=sf.read(j[0]); x=ss.resample_poly(a,1,2) if sr==48000 else a; z=swf.land(x); return (z and z['mid'],z and z['end']-z['mid'],z and z['fall'],round(9*max(0,-clarity(x,j[1])-.09),2) if j[2]==0 else 0.,voiceprint(x),len(x)/SR)
    except Exception: return None
def typical(L):   # L: (mood, voice print, seconds) -> what he sounds like in each mood, and how close a take of a given length usually comes
    V={}
    for m in (0,1,2):
        Q=[(e,n) for q,e,n in L if q==m and e is not None and n>.25]; G=[e for e,n in Q if n>1.1]
        if len(G)<20: continue
        C=np.mean(G,0); C/=np.linalg.norm(C); w=np.linalg.lstsq(np.array([[1,np.log(n)] for _,n in Q]),np.array([float(e@C) for e,_ in Q]),rcond=None)[0]; V[str(m)]=dict(c=[round(float(q),5) for q in C],w=[float(q) for q in w])
    return V
def recheck(r,c,mood=0,V=None):
    if not c: return
    r['mid'],r['end'],r['fall']=c[:3]; r['husk']=0. if 'clear' in r else c[3]; v=(V or {}).get(str(mood))
    if v and c[4] is not None: r['like']=round(float(c[4]@np.array(v['c'],np.float32))-v['w'][0]-v['w'][1]*np.log(max(.25,c[5])),3); r['husk']=round(r['husk']+8*max(0,-r['like']-.075),2)   # doesn't sound like himself
def after(r,text,mood):   # how good a take will be once its level has been evened out
    m=r.get('mid'); d=0 if m is None else max(-1.8,min(1.8,want(text,mood)-m)); return round(mark(dict(r,mid=m if m is None else m+d),text,mood)+.22*abs(d)+r.get('husk',0)+(.9 if r.get('nm') is None and NAME.match(text) else 0),2)   # (a name at the end that nobody has listened to for its loudness counts less)
def ride(x,mood):   # a booth rides the level: a last word that trails off ("Touchdown, Jaguars") comes up to meet the first one. Breath and silence stay where they are
    e=np.sqrt(np.maximum(ss.sosfiltfilt(ss.butter(2,6.,fs=SR,output='sos'),x*x,padlen=min(len(x)-1,3000)),1e-12)); d=20*np.log10(e/np.percentile(e,93)); up=np.clip(-d,0,40)*(.32,.48,.68)[mood]; up=np.minimum(up,(4.,6.5,9.)[mood])*np.clip((d+32)/9,0,1); return x*10**(up/20)
def tidy(x,text,mood=0):
    for f in (lambda y:start(y,text),soft,lambda y:finish(y,text,mood==2)):
        try:
            y=f(x)
            if len(y)>len(x)*.4 and np.isfinite(y).all(): x=y
        except Exception as e: print('!!',text,repr(e)[:80])
    return x
_ear=[None,0]
def ear():   # the listener, where there is one
    if not _ear[1]:
        _ear[1]=1
        if os.path.exists(os.environ.get('EARS','/home/claude/voice/m/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8')+'/tokens.txt'):
            import vc; z=np.zeros(8400,np.float32); _ear[0]=lambda x:[w for w,_ in vc.hear(np.concatenate([z,np.asarray(x,np.float32),z]))[1]]
    return _ear[0]
def fix(x,text):   # a false start, or a pause in the wrong place
    try: y,did=mend(x,text,ear())
    except Exception as e: print('!!',text,repr(e)[:80]); return x
    if did: print('mended:',text,'|',', '.join(did),flush=True)
    return y
def one(j):
    p,mood,kb,rate,text,mid=(tuple(j)+(None,))[:6]; a,sr=sf.read(p,dtype='float64'); x=ss.sosfilt(ss.butter(2,58,'high',fs=sr,output='sos'),a); x=ss.resample_poly(x,1,2) if sr==48000 else ss.resample_poly(x,SR,sr); t,L=level(x); top=np.percentile(L,96); k=np.where(L>top-36)[0]
    if len(k)<4: return b'',0,None
    s=max(0,int((t[k[0]]-.018)*SR)); e=min(len(x),int((t[k[-1]]+.07)*SR)); x=fix(x[s:e].copy(),text); x=even(x,text,mood); lo=.0605; x=pace(x,max(.87,rate/lo) if rate and rate<lo else 1.); x=tidy(x,text,mood); n=int(.03*SR); en=np.sqrt(np.convolve(x*x,np.ones(n)/n,'same')); r=np.sqrt((x*x)[en>np.percentile(en,95)*.3].mean()); x*=LEV[mood]/r
    z=swf.land(x); x=ride(x,mood); en=np.sqrt(np.convolve(x*x,np.ones(n)/n,'same')); r=np.sqrt((x*x)[en>np.percentile(en,95)*.3].mean()); x*=LEV[mood]/r
    # the loud parts held in a little, the way a broadcast booth does
    g=np.sqrt(ss.lfilter(*ss.butter(1,14/(SR/2)),x*x).clip(1e-10)); x*=np.minimum(1,(LEV[mood]*1.1/g))**.3; f=int(.005*SR); q=min(len(x)//4,int(.045*SR)); x[:f]*=np.linspace(0,1,f); x[-q:]*=np.cos(np.linspace(0,np.pi/2,q))**2; x=np.tanh(x*1.15)/1.15
    e=lameenc.Encoder(); e.set_bit_rate(kb); e.set_in_sample_rate(SR); e.set_channels(1); e.set_quality(2); e.silence(); return bytes(e.encode((np.clip(x,-1,1)*32767).astype('<i2').tobytes()))+bytes(e.flush()),round(len(x)/SR*1000),z and [round(z['mid'],1),round(z['end']-z['mid'],1),round(z['fall'],1)]
end=lambda t:2 if t.endswith('...') else 1 if t.rstrip()[-1] in '.!?' else 0
def build(out,*got):
    os.makedirs(out,exist_ok=True)
    B=json.load(open('lab/bank.json')); PK=json.load(open('lab/packs.json')); core=set(json.load(open('lab/core.json'))); C=json.load(open('lab/say_cfg.json')); R={}
    A=[]
    for g in got:
        for f in sorted(glob.glob(g+'/say-*.json')):
            for r in json.load(open(f)):
                r['path']='%s/%05d.flac'%(g,r['i']); b=B[r['i']]
                if b[0]==r['k'] and r.get('y',b[1]) in (b[5] or b[1],b[1]) and os.path.exists(r['path']): A.append(r)   # (not the ones recorded before the words changed)
    with ProcessPoolExecutor() as ex:
        Q=list(ex.map(check,[(r['path'],B[r['i']][1],B[r['i']][2]) for r in A],chunksize=32))
    V=typical([(B[r['i']][2],c[4],c[5]) for r,c in zip(A,Q) if c]); json.dump(V,open(out+'/voice.json','w'))
    for r,c in zip(A,Q): recheck(r,c,B[r['i']][2],V)
    for r in A:
        b=B[r['i']]; o=R.get(r['k']); r['m']=after(r,b[1],b[2])
        if o is None or r['m']<o['m']: R[r['k']]=r
    os.makedirs(out,exist_ok=True); hot={PK['c'][k] for k in core if k in PK['c']}; I=sorted(R.values(),key=lambda r:r['i'])
    with ProcessPoolExecutor() as ex: Z=dict(zip([r['i'] for r in I],ex.map(one,[(r['path'],B[r['i']][2],56 if r['i'] in hot else 40,r.get('rate') or 0,B[r['i']][1],r.get('mid')) for r in I],chunksize=32)))
    tot=0;miss=0
    for name,L in PK.items():
        for part in ((0,1) if name=='c' else (0,)):
            H=[];D=[]
            for k,i in sorted(L.items()):
                if name=='c' and (k in core)==bool(part): continue
                if i not in Z or not Z[i][0]: miss+=1; continue
                b,ms=Z[i][:2]; H.append([k,len(b),ms,end(B[i][1])]); D.append(b)
            h=json.dumps(H,separators=(',',':'),ensure_ascii=False).encode(); fn=('c2.bin' if part else 'c.bin') if name=='c' else 't_%s.bin'%re.sub('[^A-Za-z0-9]','',name); open('%s/%s'%(out,fn),'wb').write(struct.pack('<I',len(h))+h+b''.join(D)); n=len(h)+4+sum(map(len,D)); tot+=n; print(fn,len(H),'phrases %d KB'%(n/1024))
    for r in R.values():
        r.pop('path',None); z=(Z.get(r['i']) or (0,0,None))[2]; r['raw']=r.get('mid')
        if z: r['mid'],r['end'],r['fall']=z   # as it sounds on the site
    json.dump(list(R.values()),open(out+'/report.json','w'),separators=(',',':'),ensure_ascii=False); s=np.array([r['m'] for r in R.values()]); print('all %.1f MB, %d recorded, %d missing | just right %.0f%%, weak (over 2) %.1f%%'%(tot/1048576,len(R),miss,100*np.mean(s<=C['ok']),100*np.mean(s>2)))
if __name__=='__main__': build(*sys.argv[1:])
