# A pitch reader that copes with a husky voice (SwiftF0), and where a phrase lands at its very end
import os,numpy as np,scipy.signal as ss
from swift_f0 import SwiftF0
_d=None
def f0(a,sr=24000,conf=.6):   # -> times, semitones over 100 Hz, how sure
    global _d
    if _d is None:
        try: _d=SwiftF0(threads=int(os.environ.get('F0_THREADS','2')))
        except TypeError: _d=SwiftF0()
    x=ss.resample_poly(np.asarray(a,float),2,3) if sr==24000 else np.asarray(a,float); x=x/max(1e-6,np.abs(x).max())*.8; r=_d.detect(x.astype(np.float32),16000,55.,480.); f=np.asarray(r.pitch_hz,float); c=np.asarray(r.confidence,float); t=np.asarray(r.timestamps,float); return t,12*np.log2(np.maximum(f,1)/100),c
def land(a,sr=24000):
    """-> dict: mid (his level through the phrase), end (last 80 ms he's voiced), peak (highest in the last half second), fall (peak to end), slope of the last 250 ms"""
    t,f,c=f0(a,sr); n=int(.02*sr); a=np.asarray(a,float); e=np.sqrt(np.convolve(a*a,np.ones(n)/n,'same')); E=e[(t*sr).astype(int).clip(0,len(e)-1)]; ok=(c>.55)&(E>E.max()*.025)
    if ok.sum()<8: return None
    T,F=t[ok],f[ok]; m=float(np.median(F)); z=F[T>=T[-1]-.08]; h=F[T>=T[-1]-.5]; end=float(np.median(z)); pk=float(np.percentile(h,95)); q=T>=T[-1]-.25; sl=float(np.polyfit(T[q],F[q],1)[0]) if q.sum()>4 else 0.; return dict(mid=m,end=end,peak=pk,fall=pk-end,slope=sl,lo=float(np.percentile(F,6)),hi=float(np.percentile(F,94)),voiced=float(ok.mean()))
