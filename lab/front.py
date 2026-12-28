# How does a take start? Finds what's left of the words said before it, or a hiss that doesn't belong.
import re,numpy as np,scipy.signal as ss
SR=24000; hp=ss.butter(4,4000,'high',fs=SR,output='sos')
def lev(x,w=.01): n=int(w*SR); h=int(.0025*SR); c=np.cumsum(np.concatenate([[0],x**2])); i=np.arange(0,len(x)-n,h); return i/SR+w/2,10*np.log10((c[i+n]-c[i])/n+1e-12)
def front(x,text):
    """-> where the phrase really starts (seconds), and what's wrong with its start ('' when clean)"""
    t,l=lev(x); top=np.percentile(l,96); L=l-top; H=lev(ss.sosfilt(hp,x))[1]-l; v=(L>-15)&(H<-9); on=next((i for i in range(len(L)-8) if v[i:i+8].all()),None)
    if on is None: return 0.,'no voice'
    a=max(0,on-72); st=0
    # the quietest spot before his voice comes in; anything louder before that belongs to the lead-in
    j=a+int(np.argmin(L[a:on+1]))
    if L[j]<-21 and j>0 and L[:j].max()>max(L[j]+7,-34): st=j
    w=re.sub(r'\{[^}]*\}','n',text).strip().lower(); s0=w[:2]; hs=[i for i in range(st,on) if H[i]>-7 and L[i]>-36]; lo=max((L[i] for i in hs),default=-99); n=len(hs)*.0025
    lim=(4,.24) if s0[0]=='s' else (1.6,.14) if s0[0] in 'tj' and s0!='th' or s0 in('ch','sh') else (-9,.14) if s0[0] in 'fthkcpqg' else (-17,.03)
    return float(t[st]),('hiss %.0f dB for %.0f ms'%(lo,n*1000) if lo>lim[0] or n>lim[1] else '')
