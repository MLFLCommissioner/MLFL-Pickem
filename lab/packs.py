# Cuts every recording down to its piece, evens out the loudness, and makes the files the site plays: one that's shared and one for each team.
import os,sys,json,struct,glob,numpy as np,soundfile as sf,scipy.signal as ss,lameenc
from concurrent.futures import ProcessPoolExecutor
SR=24000
def env(x,w): n=int(w*SR); return np.sqrt(np.convolve(x*x,np.ones(n)/n,'same')+1e-12)
def booth(x):   # a broadcast booth: clean low end, a little presence, evened out
    x=ss.sosfilt(ss.butter(2,80,'high',fs=SR,output='sos'),x)
    for f,q,g in ((170,.9,1.5),(3300,.9,2.)):
        A=10**(g/40); w=2*np.pi*f/SR; al=np.sin(w)/2/q; b=np.array([1+al*A,-2*np.cos(w),1-al*A]); a=np.array([1+al/A,-2*np.cos(w),1-al/A]); x=ss.lfilter(b/a[0],a/a[0],x)
    e=env(x,.03); L=np.sqrt((e[e>np.percentile(e,95)*.25]**2).mean()); x=x/L*.12; e=np.sqrt(ss.lfilter(*ss.butter(1,14/(SR/2)),x*x).clip(1e-10)); return x*np.minimum(1,(.12/e)**.35)
def trim(b,pre=.012,post=.045):   # keeps soft endings (the "s" in Downs) as well as the loud part
    e=env(b,.01); h=env(ss.sosfilt(ss.butter(4,3000,'high',fs=SR,output='sos'),b),.01); nf,nh=np.percentile(e,4),np.percentile(h,4); i=np.where((e>max(.0035,e.max()*.035,nf*2.2))|(h>max(.0012,h.max()*.08,nh*2.5)))[0]
    if not len(i): return b
    s=max(0,i[0]-int(pre*SR)); t=min(len(b),i[-1]+int(post*SR)); return b[s:t]
def one(j):
    p,se,mood=j; a,sr=sf.read(p,dtype='float64'); x=booth(a); b=trim(x[int(se[0]*SR):int(se[1]*SR)]).copy(); f=min(len(b)//4,int(.006*SR)); g=min(len(b)//3,int(.03*SR)); b[:f]*=np.linspace(0,1,f); b[-g:]*=np.cos(np.linspace(0,np.pi/2,g))**2; b*=1.22 if mood=='big' else 1.; b=np.tanh(b*1.25)/1.25
    e=lameenc.Encoder(); e.set_bit_rate(40); e.set_in_sample_rate(SR); e.set_channels(1); e.set_quality(2); e.silence(); return bytes(e.encode((np.clip(b,-1,1)*32767).astype('<i2').tobytes()))+bytes(e.flush()),round(len(b)/SR*1000)
def build(got,out):
    R={}
    for f in sorted(glob.glob(got+'/rec-*.json')):
        for r in json.load(open(f)): R[int(r['f'])]=r
    M=json.load(open('lab/packmap.json')); os.makedirs(out,exist_ok=True); use=[i for i in R if R[i].get('se') and os.path.exists('%s/%05d.flac'%(got,i))]
    with ProcessPoolExecutor() as ex: Z=dict(zip(use,ex.map(one,[('%s/%05d.flac'%(got,i),R[i]['se'],R[i]['m']) for i in use],chunksize=24)))
    tot=0; miss=[]
    for name,L in M.items():
        H=[];D=[]
        for k,i in sorted(L):
            if i not in Z: miss.append(k); continue
            b,ms=Z[i]; H.append([k,len(b),ms]); D.append(b)
        h=json.dumps(H,separators=(',',':'),ensure_ascii=False).encode(); fn='c.bin' if name=='c' else 't_%s.bin'%''.join(c for c in name if c.isalnum()); open('%s/%s'%(out,fn),'wb').write(struct.pack('<I',len(h))+h+b''.join(D)); n=len(h)+4+sum(map(len,D)); tot+=n; print(fn,len(H),'clips',n//1024,'KB')
    json.dump(list(R.values()),open(out+'/report.json','w'),separators=(',',':')); print('all %.1f MB, %d recorded, %d missing'%(tot/1048576,len(R),len(miss)),miss[:20])
if __name__=='__main__': build(sys.argv[1],sys.argv[2])
