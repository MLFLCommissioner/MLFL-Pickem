# How hard he hits the T in twenty, thirty, forty... People let it go soft ("twenny", "thirdy"); a robot doesn't.
import re,numpy as np,scipy.signal as ss
SR=24000; TY=re.compile(r'(twenty|thirty|forty|seventy|eighty|ninety)$',re.I)
def lev(y,w=.008): n=int(w*SR); c=np.cumsum(np.concatenate([[0],np.asarray(y,float)**2])); return 10*np.log10((c[n:]-c[:-n])/n+1e-12)[::24]   # every ms
_v=ss.butter(3,[150,1100],'band',fs=SR,output='sos'); _h=ss.butter(4,3600,'high',fs=SR,output='sos')
def tee(c,W):
    """c: a take, W: its words and when they start. -> how hard the hardest T inside such a number is: 0 none, about 1 clear, 2 and up crisp"""
    M=lev(ss.sosfiltfilt(_v,c)); H=lev(ss.sosfiltfilt(_h,c)); n=len(M); top=M.max(); worst=0.
    for i,(w,t) in enumerate(W):
        if not TY.match(w): continue
        unit=W[i+1][0] if i+1<len(W) else ''; two=unit=='two'; e=W[i+2][1] if unit in ('one','two','three','four','five','six','seven','eight','nine') and i+2<len(W) else W[i+1][1] if i+1<len(W) and unit not in ('one','two','three','four','five','six','seven','eight','nine') else n/1000.
        a=int(max(0,t-.02)*1000); b=int(min(n,e*1000+40))
        # the first vowel of the number
        k=np.arange(a,min(b,a+330)); 
        if len(k)<60: continue
        v=a+int(np.argmax(M[a:min(b,a+330)])); pk=M[v]; s=[]; j=v
        while j<b-15:
            if M[j]<pk-16:   # the voice drops out: how quiet, how long, and is there a puff at the end of it
                q=j
                while q<b and M[q]<pk-16: q+=1
                g=slice(j,q); cl=float(((M[g]<pk-22)&(H[g]<H[max(0,v-30):v+30].max()-2)).sum()); hi=float(H[j:min(n,q+12)].max()-pk); lo=float(np.percentile(H[g],15)-pk) if q-j>8 else hi
                if q<b or q>=n-2: s.append((cl,hi,hi-lo,q-j,j-v))
                j=q+1
            else: j+=1
        s=[x for x in s if x[4]<330]   # near the first vowel, so it's the T of the number and not what comes after it
        if unit=='' :   # the number ends the phrase: look from the end too. A short last syllable with a silence and a puff in front of it is a hard T
            u=n-1; r=[]
            while u>0 and M[u]<top-24: u-=1
            pe=M[max(0,u-160):u+1].max(); z=u
            while z>0 and M[z]>pe-15: z-=1
            if 45<u-z<235 and z>120:
                q=z
                while q>0 and M[q]<pe-13 and z-q<170: q-=1
                g=slice(q,z+1); cl=float(((M[g]<pe-20)&(H[g]<H[z-5:z+45].max()-8)).sum()); hi=float(H[z-22:z+30].max()-pe); s.insert(0,(cl,hi,hi-float(np.percentile(H[g],15)-pe),z-q,0))
        S=[min(cl,80)/35*min(2.,max(0.,(hi+34)/12))*min(1.,max(0.,(up-6)/10)) for cl,hi,up,L,_ in (s[:2] if unit=='' else s[:1])]; worst=max([worst]+S)
    return round(worst,2)
