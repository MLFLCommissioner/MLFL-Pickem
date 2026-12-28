# One yardstick for every take, whenever it was recorded: how far off it is, by what he likes now
# (sentences come down at the end but not like a stone, and the calm lines all sit at the same level).
import re
SHUT=r'(six|eight|it|up|out|back|short|left|right|snap|flag|kick|stop)[.!]$'
def tone(mid,mood): return .8 if mid is None else (2.2 if mood==0 else .6)*max(0,abs(mid-(5.,8.8,14.6)[mood])-(1.2 if mood==0 else 2.2))   # (no clear pitch anywhere: not one to keep if there's a better one)
def close(text,mood,end,fall):
    t=text.strip(); f=fall or 0
    if t[-1] not in '.!' or t.endswith('...'):
        if end is None: return 0
        return .25*max(0,end-2.5)+.25*max(0,-end-4.5) if t.endswith(',') else .2*max(0,abs(end)-4)
    if end is None: return .6
    if re.search(SHUT,t,re.I): return min(3,.75*max(0,end+1.2)+.35*max(0,2.8-f))+.2*max(0,f-12)
    return min(3.5,.75*max(0,end+(2.9,3.2,3.9)[mood])+.35*max(0,4.5-f))+.32*max(0,-end-(7.5,8.5,9.)[mood])+.2*max(0,f-(11.,12.,13.)[mood])
def mark(r,text,mood):
    p=r.get('p')
    if p and len(p)>=7: rest=p[0]+p[1]+p[4]+p[5]+p[6]
    else:   # an old note without the parts: take out what the old rules charged for the ending and the level
        x=r.get('end'); t=text.strip(); fin=t[-1] in '.!' and not t.endswith('...'); o3=0 if x is None else .45*max(0,x+(2.2,2.,1.6)[mood]) if fin else .25*max(0,x-2.5)+.25*max(0,-x-4.5) if t.endswith(',') else .2*max(0,abs(x)-4); o2=.6 if r.get('mid') is None else .35*max(0,abs(r['mid']-(4.9,8.4,14.4)[mood])-(2.3,3.,3.)[mood]); rest=max(0,r['s']-o2-o3)
    return round(rest+tone(r.get('mid'),mood)+close(text,mood,r.get('end'),r.get('fall'))+(1. if r.get('front') else 0),2)
