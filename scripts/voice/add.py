# Puts the new whole calls where the site can play them: the sound in a file of its own (av/wa-*.bin), and what's in it on each team's list (av/w-<team>-*.json,
# named in av/w.json). What a team can use from another team's recordings (the same name) is only added to its list.   add.py <list> [folder from say.py]
import os,sys,json,re,hashlib,numpy as np
H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H); from phrases import SAY,nz,spoken
A=os.environ.get('AV','av')+'/'; SR=24000; LEV={0:.135,1:.142,2:.168}
def rms(x): e=np.sqrt(np.convolve(x*x,np.ones(720)/720,'same')); return np.sqrt((x*x)[e>np.percentile(e,95)*.3].mean())
def enc(x):
    import lameenc; e=lameenc.Encoder(); e.set_bit_rate(64); e.set_in_sample_rate(SR); e.set_channels(1); e.set_quality(2); e.silence(); return bytes(e.encode((np.clip(x,-1,1)*32767).astype('<i2').tobytes()))+bytes(e.flush())
def pattern(k,t): x=re.sub(r'\{[^}]*\}','N',t); return k.split('|')[0]+':'+' '.join(w for w in re.findall(r"[a-z']+",x.lower()) if len(w)>1)[:60]
# A shout where his voice goes way up (it sounds like it breaks) isn't used, however good the rest of the call is; "he finds a hole!" and the like stay calmer still.
# A name that has a pronunciation of its own by now, but was still said some other way when this was recorded (it was corrected in the meantime): that sentence isn't used.
# Nor is one where the name still came out clearly wrong after all the tries (hear.py).
TRICKY={nz(n):n for n in SAY}
def wrong(k,w,t): a=k.split('|'); n=TRICKY.get(a[1]) if len(a)>1 else None; return bool(n) and spoken(n,t) not in w
WILD=lambda k,tn:tn[0]>13. or k.split('|')[0] in('room','gone') and (tn[0]>10.6 or len(tn)>3 and tn[3]>12)
def main(lst,folder=None):
    J=json.load(open(lst)); L=json.load(open(A+'w.json')); T={}; team=lambda t:T.setdefault(t,json.load(open(A+L['w'][t]))) if t in L['w'] else None; old=set(L['w'].values()); n=0
    ix=lambda j,w,x:j[w].index(x) if x in j[w] else (j[w].append(x),len(j[w])-1)[1]
    for t,C in J.get('copy',{}).items():   # the same name on another team
        j=team(t); src={}
        if not j: continue
        for k,u in C:
            o=src.setdefault(u,json.load(open(A+L['w'][u])))
            for e in [e for e in o['t'] if any(p[0]>=0 and o['k'][p[0]]==k for p in e[6])][:4]:
                me=next((z for z in j['t'] if z[0]==e[0] and z[1]==e[1]),None)   # this recording is on the list already: only what's new about it is added
                if not me: me=e[:6]+[[[-1]+p[1:8]+[ix(j,'p',o['p'][p[8]])]+p[9:] for p in e[6]]]; j['t'].append(me)
                for z,p in zip(me[6],e[6]):
                    if p[0]>=0 and o['k'][p[0]]==k and z[0]<0: z[0]=ix(j,'k',k); n+=1
    m=0; blob=[]; size=0; new=[]
    if folder and os.path.exists(folder+'/done.json'):
        import soundfile as sf
        for r in json.load(open(folder+'/done.json')):
            P=r['parts']; j=team(r['team'])
            if not j or r['s']>2 or r['why'].get('words',0)>1.2 or r['why'].get('voice',0)>.9 or len(P)!=len(r['seg']) or any(p[0] is None or p[1] is None for p in P): continue
            x=sf.read(r['file'])[0].astype(float); a=max(0,P[0][0]); x=x[int(a*SR):int(min(len(x)/SR,P[-1][1])*SR)].copy(); x*=min(LEV[r['mood']]/max(1e-4,rms(x)),.98/max(1e-4,np.abs(x).max())); q=int(.010*SR); x[:q]*=np.linspace(0,1,q); q=int(.05*SR); x[-q:]*=np.linspace(1,0,q); on=int(np.argmax(np.abs(x)>=np.abs(x).max()*.02)); b=enc(x); W=[]
            for (k,w),p,tn,c,en,nm in zip(r['seg'],P,r['tone'],r['cut'],r['ends'],r.get('names') or [None]*len(P)): tn=tn or [r['mid'] or 6.]*3; W.append([-1 if r['mood']==2 and WILD(k,tn) or wrong(k,w,r['team']) or (nm or 0)>.45 else ix(j,'k',k),round((p[0]-a)*1000),round((p[1]-a)*1000),round(tn[1]*10),round(tn[2]*10),round(tn[0]*10),int(c),round((p[2] or 0)*1000),ix(j,'p',pattern(k,w)),round(10*en)])
            if r.get('dead'): W[-1][9]=99   # (chopped off at the end: not used, and said again some day)
            new.append((j,[len(L['f']),size,len(b),round(on/SR*1000),r['mood'],round(r['s']*10),W])); blob.append(b); size+=len(b)
    b=b''.join(blob); f='wa-%s.bin'%hashlib.sha256(b).hexdigest()[:10]
    if blob and f not in L['f']:   # (not a second time)
        open(A+f,'wb').write(b); L['f'].append(f); m=len(new); [j['t'].append(e) for j,e in new]
    for t,j in T.items(): b=json.dumps(j,separators=(',',':'),ensure_ascii=False).encode(); f='w-%s-%s.json'%(re.sub('[^A-Za-z0-9]','',t),hashlib.sha256(b).hexdigest()[:10]); open(A+f,'wb').write(b); L['w'][t]=f
    if T:
        json.dump(L,open(A+'w.json','w'),separators=(',',':'))
        for f in old-set(L['w'].values()): os.path.exists(A+f) and os.remove(A+f)
    print(m,'new calls,',n,'shared with another team;',len(T),'lists changed')
if __name__=='__main__': main(*sys.argv[1:3])
