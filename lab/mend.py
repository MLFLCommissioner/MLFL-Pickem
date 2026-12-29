# A false start ("fr… from their own thirteen") or a pause where nobody would take one ("Paye … has it!"): cut out, or closed up.
import re,numpy as np
SR=24000; STEP=240
def pieces(x,drop=36,join=.055):
    """where there's sound: [start, end, how loud next to his voice]"""
    if len(x)<STEP*6: return []
    c=np.cumsum(np.concatenate([[0],np.asarray(x,float)**2])); i=np.arange(0,len(x)-STEP,STEP); L=10*np.log10((c[i+STEP]-c[i])/STEP+1e-12); top=np.percentile(L,95); on=np.concatenate([[0],(L>top-drop).astype(int),[0]]); S=[]
    for a,b in np.flatnonzero(np.diff(on)).reshape(-1,2):
        q=float(L[a:b].max()-top)
        if S and (a-S[-1][1])*.01<join: S[-1][1]=b; S[-1][2]=max(S[-1][2],q)
        else: S.append([a,b,q])
    return [[a*.01,b*.01,q] for a,b,q in S]
def closed(x,a,b,left):   # takes the middle out of a silence
    i=int((a+left*.55)*SR); j=int((b-left*.45)*SR); f=int(.004*SR)
    if j-i<2*f: return x
    y=np.concatenate([x[:i],x[j:]]); w=np.linspace(0,1,f); y[i-f:i]=x[i-f:i]*(1-w)+x[j-f:j]*w; return y
plain=lambda t:re.sub(r'\{[^}]*\}','n',t)
def pauses(text): return len(re.findall(r'[,.!?;:]\s+\S',plain(text)))
def line(text):   # its own words, when there's no name in it
    if '{' in text: return None
    import vc; return vc.norm(text)
EXTRA=('uh','um','oh','a','the','and','but','mm','hm','h','f','th')
def mend(x,text,words=None,most=.15,left=.1):
    """words(x) -> the words he's heard saying (without it only what's quiet or plainly empty is touched). -> (x, what was done)"""
    did=[]; S=pieces(x); want=None
    # something short in front, then nothing, then the line: gone if the whole line is still there without it
    for _ in range(3):
        if len(S)<2 or S[0][1]-S[0][0]>.36 or S[1][0]-S[0][1]<.1: break
        y=x[max(0,int((S[1][0]-.03)*SR)):].copy(); f=int(.006*SR); y[:f]*=np.linspace(0,1,f)
        if words:
            want=want or words(x); g=words(y)
            if not (g==want or (g and (g==line(text) or (len(want)>len(g) and want[-len(g):]==g and want[0] in EXTRA and not plain(text).lower().startswith(want[0]))))): break
            want=g
        elif S[0][2]>-18: break
        did.append('%.2f s of something in front'%(S[1][0]-S[0][0])); x=y; S=pieces(x)
    # a click after the end
    if len(S)>1 and S[-1][1]-S[-1][0]<.07 and S[-1][2]<-18 and S[-1][0]-S[-2][1]>.09:
        y=x[:int((S[-2][1]+.05)*SR)].copy(); f=int(.04*SR); y[-f:]*=np.linspace(1,0,f)
        if not words or words(y)==(want or words(x)): did.append('a click at the end'); x=y; S=pieces(x)
    # the longest silences belong to the commas; one anywhere else is closed up, and a comma doesn't take forever either
    p=plain(text); n=pauses(text); G=sorted(((S[i+1][0]-S[i][1],S[i][1],S[i+1][0]) for i in range(len(S)-1)),reverse=True)
    lim,to=(.36,.3) if re.search(r'[.!?]\s+\S',p) else (.17,.14) if re.match('(First|Second|Third|Fourth) and',p) else (.26,.22)
    for g,a,b,l in sorted([(g,a,b,left) for g,a,b in G[n:] if g>most]+[(g,a,b,to) for g,a,b in G[:n] if g>lim],key=lambda q:-q[1]): x=closed(x,a,b,l); did.append('a %.2f s pause'%g)
    return x,did
