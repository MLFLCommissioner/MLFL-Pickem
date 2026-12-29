# Finds the sentences once more in recordings that were cut by an older version.   regrade.py <out.json> <folder with recordings>
import os,sys,json,glob,time,numpy as np,soundfile as sf,multiprocessing as mp
H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H); T={}
for f in sorted(glob.glob(H+'/../takes_*.json')+glob.glob(H+'/takes_*.json')):
    for t in json.load(open(f)): T.setdefault(t['id'],t)
def one(a):
    import grade as G
    i,take,f=a; x,_=sf.read(f); r=G.grade(x.astype(np.float32),T[i]['seg'],T[i]['mood']); return dict({k:v for k,v in r.items() if k not in('said','holes')},id=i,take=take)
if __name__=='__main__':
    L=[]; t0=time.time()
    for f in glob.glob(sys.argv[2]+'/**/w-*.json',recursive=True):
        for r in json.load(open(f)):
            p=os.path.dirname(f)+'/%s.flac'%r['id']
            if (r.get('v') or 0)<5 and r['id'] in T and os.path.exists(p): L.append((r['id'],r.get('take'),p))
    print(len(L),'to go',flush=True); R=[]
    with mp.Pool(int(os.environ.get('PROCS',os.cpu_count() or 2))) as P:
        for r in P.imap_unordered(one,L,chunksize=6):
            R.append(r)
            if len(R)%100==0: print(len(R),'%.0f min'%((time.time()-t0)/60),flush=True)
    json.dump(R,open(sys.argv[1],'w'),default=float,separators=(',',':')); print('%d done, good %.0f%%, %.0f min'%(len(R),100*np.mean([r['s']<=.8 for r in R] or [0]),(time.time()-t0)/60))
