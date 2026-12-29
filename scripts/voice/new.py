# New players for the announcer. Looks at who's on each team now, sees whose name he can't say yet, and
#  - copies the recording if another team's file already has it (a trade, or a name two players share),
#  - puts the rest on the list to record.   new.py <list to write>
# What's new goes in small files of its own ("+" in av/list.json), so the big team files stay as they are.
import json,os,struct,sys,collections,hashlib
H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H); from phrases import NF,SAY,forms,last,nz,spoken
MAX=int(os.environ.get('MAX_NEW','160')); A=os.environ.get('AV','av')+'/'
def read(p):
    b=open(p,'rb').read(); n=struct.unpack('<I',b[:4])[0]; o=4+n; E=collections.OrderedDict()
    for k,z,ms,e in json.loads(b[4:o]): E[k]=(b[o:o+z],ms,e); o+=z
    return E
def pack(E): h=json.dumps([[k,len(d),ms,e] for k,(d,ms,e) in E.items()],separators=(',',':'),ensure_ascii=False).encode(); return struct.pack('<I',len(h))+h+b''.join(d for d,_,_ in E.values())
def listed(): return json.load(open(A+'list.json'))
def save(L,X):
    """Adds a file with these phrases ("Team~n|name|form"). Six of them become one."""
    if not X: return
    P=L.get('+',[]); old=[]
    if len(P)>=5:
        for f in reversed(P): X=dict(read(A+f),**X)   # the newest one has the last word
        old=P; P=[]
    d=pack(X); f='x-%s.bin'%hashlib.sha256(d).hexdigest()[:10]; open(A+f,'wb').write(d); L['+']=P+[f]; json.dump(L,open(A+'list.json','w'),separators=(',',':'))
    keep={v for w in L.values() for v in (w if isinstance(w,list) else [w])}|set(old)
    for g in os.listdir(A):
        if g.startswith('x-') and g not in keep: os.remove(A+g)   # merged the time before last: nobody's page still asks for it
if __name__=='__main__':
    P=json.load(open('players.json'))['players']; L=listed(); T={t:dict(read(A+f)) for t,f in L.items() if t not in('c','+')}; X={}
    for f in L.get('+',[]):
        for k,v in read(A+f).items(): t,k=k.split('~',1); T.get(t,{})[k]=v
    SP={nz(n):'{%s}'%p for n,p in SAY.items()}; how=lambda key,t:spoken('Etienne',t) if key=='etienne' else SP.get(key,key); have={}
    for t,E in T.items():
        for k,v in E.items():
            if k.startswith('n|'): _,key,f=k.split('|'); have.setdefault((how(key,t),f),v)
    need=collections.OrderedDict()
    for p in sorted(P,key=lambda p:-p['g']*max(.05,p['avg'])):
        if p['t'] not in T: continue
        ln=last(p['n']); sp=spoken(ln,p['t']); key=nz(ln)
        for f in forms(p):
            k='n|%s|%s'%(key,f)
            if k in T[p['t']] or p['t']+'~'+k in X: continue
            v=have.get((sp if '{' in sp else key,f))
            if v: X[p['t']+'~'+k]=v; continue
            x,m=NF[f]; i='%s|%s'%(sp,f); q=need.setdefault(i,{'id':i,'text':x.replace('N',sp,1),'mood':m,'name':ln if '{' in sp else sp,'to':[],'late':{'ij':1,'bk':2}.get(f,0)}); q['to']+=[[p['t'],k]] if [p['t'],k] not in q['to'] else []
    save(L,X); N=sorted(need.values(),key=lambda q:q['late'])[:MAX]; json.dump(N,open(sys.argv[1],'w'),ensure_ascii=False,indent=0)
    print('%d copied from another team, %d to record%s'%(len(X),len(N),' (of %d; the rest next time)'%len(need) if len(need)>len(N) else ''),[q['text'] for q in N[:6]])
    if os.environ.get('GITHUB_OUTPUT'): open(os.environ['GITHUB_OUTPUT'],'a').write('record=%d\nmoved=%d\n'%(len(N),len(X)))
