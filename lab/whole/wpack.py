# Puts the whole calls into the files the site plays.   wpack.py <out folder> <folder with recordings> [...]     (lists: takes_*.json next to this or in lab/)
# PREV=<folder of an earlier pack>: what's in its files stays there, only what's new goes into new files.
# Recordings go into big files (wa-*.bin, a call is fetched by its place in the file). What's in them goes into small lists: one for every game (w-c-*.json) and one for each team.
import os,sys,json,glob,re,hashlib,collections,numpy as np,soundfile as sf,lameenc
SR=24000; OUT=sys.argv[1]; IN=sys.argv[2:]; H=os.path.dirname(os.path.abspath(__file__)); KB=int(os.environ.get('KB','40')); WORST=float(os.environ.get('WORST','2.0')); os.makedirs(OUT,exist_ok=True)
T={}
for f in sorted(glob.glob(H+'/takes_*.json')+glob.glob(H+'/../takes_*.json')+glob.glob(H+'/pilot*.json')):
    for t in json.load(open(f)): T.setdefault(t['id'],t)
R={}
for d in IN:
    for f in glob.glob(d+'/**/w-*.json',recursive=True)+glob.glob(d+'/**/graded.json',recursive=True):
        for r in json.load(open(f)):
            p=glob.glob(os.path.dirname(f)+'/%s.flac'%glob.escape(r['id']))
            if not p or r['id'] not in T: continue
            r['f']=p[0]
            if r['id'] not in R or r['s']<R[r['id']]['s']: R[r['id']]=r
print(len(R),'calls recorded')
again_=lambda i,r:(r.get('v') or 0)<6 or r['v']<7 and 'hundred' in str(T[i]['seg'])
V2={}
for f in glob.glob(H+'/../out/gr6/*.json')+glob.glob(H+'/../out/*/graded7.json'):   # graded again earlier
    for r in json.load(open(f)): V2[r['id'],r.get('take')]=r if r.get('v',0)>=V2.get((r['id'],r.get('take')),{}).get('v',0) else V2[r['id'],r.get('take')]
for i,r in R.items():
    if again_(i,r) and V2.get((i,r.get('take')),{}).get('v',0)>(r.get('v') or 0): r.update({k:v for k,v in V2[i,r.get('take')].items() if k!='f'})
def again(i):   # the first ones were cut in the wrong places: find the sentences once more
    import grade as G
    x,sr=sf.read(R[i]['f']); r=G.grade(x.astype(np.float32),T[i]['seg'],T[i]['mood']); return i,{k:v for k,v in r.items() if k not in('take','gain')}
import time; t0=time.time(); OLD=[i for i,r in R.items() if again_(i,r)]
if OLD:
    import multiprocessing as mp
    with mp.Pool(int(os.environ.get('PROCS',os.cpu_count() or 2))) as P:
        for n,(i,r) in enumerate(P.imap_unordered(again,OLD,chunksize=8)):
            R[i].update(r)
            if n%100==99: print(n+1,'of',len(OLD),'found again, %.0f min'%((time.time()-t0)/60),flush=True)
if OLD: json.dump([{k:v for k,v in R[i].items() if k not in('f','said','holes')} for i in OLD],open(OUT+'/graded7.json','w'),default=float,separators=(',',':'))
json.dump([{k:R[i].get(k) for k in('id','take','s','v','cut','why','parts','ends','mid','pace','like')} for i in R],open(OUT+'/all.json','w'),default=float,separators=(',',':'))   # (to plan what's said once more)
LEV={0:.135,1:.142,2:.168}
def rms(x): e=np.sqrt(np.convolve(x*x,np.ones(720)/720,'same')); return np.sqrt((x*x)[e>np.percentile(e,95)*.3].mean())
def enc(x):
    e=lameenc.Encoder(); e.set_bit_rate(KB); e.set_in_sample_rate(SR); e.set_channels(1); e.set_quality(2); e.silence(); return bytes(e.encode((np.clip(x,-1,1)*32767).astype('<i2').tobytes()))+bytes(e.flush())
def pattern(k,t):   # which way of saying it: the words without names and numbers
    a=k.split('|')[0]; x=re.sub(r'\{[^}]*\}','N',t); return a+':'+' '.join(w for w in re.findall(r"[a-z']+",x.lower()) if len(w)>1)[:60]
U=[]; bad=collections.Counter()
for i,r in sorted(R.items()):
    t=T[i]; P=r['parts']
    if r['s']>WORST or r['why'].get('words',0)>1.2 or r['why'].get('voice',0)>.9: bad['not good enough']+=1; continue
    if len(P)!=len(t['seg']) or any(p[0] is None or p[1] is None for p in P): bad['no clear stops']+=1; continue
    U.append((i,r,t))
print(len(U),'good enough;',dict(bad))
GOT=collections.Counter(p[0] for i,r,t in U for p,c in zip(t['seg'],r['cut']) if c); json.dump(dict(GOT),open(OUT+'/have.json','w'),separators=(',',':'))
# the files themselves, about 12 MB each
FILES=[]; cur=[]; size=0; IDX=[]; IDS={}; PREV=os.environ.get('PREV',''); OLDF={}
if PREV: OLDF=json.load(open(PREV+'/ids.json')); FILES=json.load(open(PREV+'/w.json'))['f']; print(len(OLDF),'already in',len(FILES),'files')
NOLD=len(FILES)
def flush():
    global cur,size
    if not cur: return
    b=b''.join(cur); n='wa-%s.bin'%hashlib.sha256(b).hexdigest()[:10]; open(OUT+'/'+n,'wb').write(b); FILES.append(n); cur=[]; size=0
sec=0; kept=0
for i,r,t in U:
    P=r['parts']; o=OLDF.get(i)
    if o and o[0]==r.get('take'): f,off,ln,on,a=o[1:6]; kept+=1; m=None
    else:
        x,sr=sf.read(r['f']); x=x.astype(float); assert sr==SR; a=max(0,P[0][0]); z=min(len(x)/SR,P[-1][1]); x=x[int(a*SR):int(z*SR)].copy(); g=LEV[t['mood']]/max(1e-4,rms(x)); x*=min(g,.98/max(1e-4,np.abs(x).max())); n=int(.010*SR); x[:n]*=np.linspace(0,1,n); n=int(.05*SR); x[-n:]*=np.linspace(1,0,n)
        pk=np.abs(x).max(); on=round(int(np.argmax(np.abs(x)>=pk*.02))/SR*1000); m=enc(x); sec+=len(x)/SR
        if size+len(m)>12e6: flush()
        f,off,ln=len(FILES),size,len(m)
    parts=[]
    for q,((k,w),p,tn,c,e) in enumerate(zip(t['seg'],P,r['tone'],r['cut'],r['ends'])):
        tn=tn or [r['mid'] or 6.,r['mid'] or 6.,r['mid'] or 6.,5.]; parts.append([k,round((p[0]-a)*1000),round((p[1]-a)*1000),round(tn[1]*10),round(tn[2]*10),round(tn[0]*10),int(c),round((p[2] or 0)*1000),pattern(k,w),round(e*10)])
    IDX.append([f,off,ln,on,t['mood'],round(r['s']*10),parts,i]); IDS[i]=[r.get('take'),f,off,ln,on,round(a,4)]
    if m is not None: cur.append(m); size+=len(m)
flush(); json.dump(IDS,open(OUT+'/ids.json','w'),separators=(',',':')); print('%d kept where they were; %.0f new minutes, %d new files, %.0f MB'%(kept,sec/60,len(FILES)-NOLD,sum(os.path.getsize(OUT+'/'+f) for f in FILES[NOLD:])/1e6))
# ---- who needs which ----
TEAMS=set("49ers Bears Bengals Bills Broncos Browns Buccaneers Cardinals Chargers Chiefs Colts Commanders Cowboys Dolphins Eagles Falcons Giants Jaguars Jets Lions Packers Panthers Patriots Raiders Rams Ravens Saints Seahawks Steelers Texans Titans Vikings".split())
G17=[('Ravens','Bengals'),('Commanders','Jaguars'),('Chiefs','Chargers'),('Saints','Falcons'),('Seahawks','Panthers'),('Colts','Browns'),('Giants','Cowboys'),('Bills','Dolphins'),('Vikings','Jets'),('Rams','Buccaneers'),('Steelers','Titans'),('Raiders','Cardinals'),('Lions','Bears'),('Eagles','49ers'),('Broncos','Patriots'),('Texans','Packers')]; OPP={}
for a,b in G17: OPP[a]=b; OPP[b]=a
MINE=set('h g t T x xl X XL tc q fk p kn'.split()); THEIRS=set('k z'.split()); D2=set('i bu fr'.split())
def owner(tid,k):
    """whose list a part belongs on ('' for every game)"""
    a=k.split('|'); t=tid.split('.')[0]
    if len(a)>1 and a[-1] in TEAMS: return a[-1]
    if a[0]=='s' and a[1] in TEAMS: return a[1]
    o=T[tid].get('own') or {}
    if len(a)>1 and a[1] in o: return o[a[1]]
    if len(a)<2 or a[1]=='' or t not in TEAMS: return '' if len(a)<2 or a[1]=='' or a[0] in('y','d','s','f','b','Y','zl','br','fc','dw','pb','fd','yl','ys','tt','n','tie','ck','py','pn','cd','ovr','drv','dy','jp','eq','tdc','skc','bo') else None
    s=tid.split('.')[1]; kind=re.match('[A-Za-z]+',s)[0]
    if a[0] in('y','d','s','f','b','Y','zl','br','fc','dw','pb','fd','yl','ys','tt','n','tie','ck','py','pn','cd','ovr','drv','dy','jp','eq','tdc','skc','bo'): return ''
    # a name: which team is he on?
    if kind=='s': return OPP[t] if a[0]=='q' else t             # a sack by this team
    if kind in('in','bu'): return t if a[0] in D2 else OPP[t]
    if kind=='fr': return t if a[0]=='fr' else OPP[t]
    if kind in('ko','pt') and a[0]=='r': return OPP[t]
    if a[0]=='k': return OPP[t]
    return t
KEEP=collections.defaultdict(list); COM=collections.defaultdict(list)
for n,e in enumerate(IDX):
    own=[owner(e[7],p[0]) for p in e[6]]
    for t in {o for o in own if o}: KEEP[t].append((n,own))
    for q,(o,p) in enumerate(zip(own,e[6])):
        if o=='' and p[0]: COM[p[0]].append((n,q))
PAT={}
def pack(p): return [p[1],p[2],p[3],p[4],p[5],p[6],p[7],PAT.setdefault(p[8],len(PAT)),p[9]]
def entry(n,full=None):
    e=IDX[n]; return e[:6]+[[[KI.setdefault(p[0],len(KI))]+pack(p) for p in e[6]]]
names={}
def write(name,obj): b=json.dumps(obj,separators=(',',':'),ensure_ascii=False).encode(); f='w-%s-%s.json'%(re.sub('[^A-Za-z0-9]','',name),hashlib.sha256(b).hexdigest()[:10]); open(OUT+'/'+f,'wb').write(b); names[name]=f; return len(b)
tot=0
for t,L in sorted(KEEP.items()): KI={}; PAT={}; E=[entry(n) for n,_ in L]; tot+=write(t,{'k':list(KI),'p':list(PAT),'t':E})
# for every game: the best ones of each, not all alike
KI={}; PAT={}; sel=collections.defaultdict(list); lim=lambda k:{'f':22,'y':9,'d':9,'s':6,'b':5,'br':5,'Y':4,'inc':14,'prs':8,'room':14,'xp':12,'ok':12,'up':12,'fl':10}.get(k.split('|')[0],6)
for k,L in COM.items():
    L=sorted(L,key=lambda z:(IDX[z[0]][5]+(0 if IDX[z[0]][6][z[1]][6] else 8)+(0 if z[1]==0 or IDX[z[0]][6][z[1]-1][6] else 8))); got=[]; pc=collections.Counter()
    for pas in range(3):
        for z in L:
            if len(got)>=lim(k): break
            pt=IDX[z[0]][6][z[1]][8]; fin=z[1]==len(IDX[z[0]][6])-1
            if z in got or pc[pt,fin]>pas*2: continue
            got.append(z); pc[pt,fin]+=1
    for n,q in got: sel[n].append(q)
E=[]
for n in sorted(sel): e=IDX[n]; E.append(e[:6]+[[([KI.setdefault(p[0],len(KI))] if q in sel[n] else [-1])+pack(p) for q,p in enumerate(e[6])]])
c=write('c',{'k':list(KI),'p':list(PAT),'t':E}); json.dump({'f':FILES,'w':names},open(OUT+'/w.json','w'),separators=(',',':')); print('lists: %d teams, %.0f KB each on average; every game: %d calls, %.0f KB'%(len(KEEP),tot/1e3/max(1,len(KEEP)),len(E),c/1e3))
json.dump({FILES[e[0]]+':%d.%d'%(e[1],i):re.sub(r'\{[^}]*\}',(e[6][i][0].split('|')+['','?'])[1].capitalize() or '?',T[e[7]]['seg'][i][1]) for e in IDX for i in range(len(e[6]))},open(OUT+'/words.json','w'),ensure_ascii=False)   # (for tests only)
