# Who can't the announcer say yet? Looks at who's on each team now and makes a list of plays to say for them: whole calls, each said in one breath
# ("Rush drops back. Throws it out to the left, and it's caught by Metcalf. He picks up six. Second and four."). Every sentence in them can also be
# used on its own. A name another team already has (a trade, or two players named Smith) isn't recorded again: the new team gets the same recordings.
#   plays.py <list to write> [last week's players.json: whoever has played since then comes first]
import json,os,re,sys,random,collections,time
H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H); from phrases import last,nz,spoken
ONES='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(); TENS='x x twenty thirty forty fifty sixty seventy eighty ninety'.split(); _n=lambda n:ONES[n] if n<20 else TENS[n//10]+(' '+ONES[n%10] if n%10 else '')
A=os.environ.get('AV','av')+'/'; MAX=int(os.environ.get('MAX_NEW','80')); PART,OF=int(os.environ.get('PART','0')),max(1,int(os.environ.get('OF','1'))); DAY=int(time.time()//86400)*10+PART; R=random.Random(DAY)   # (PART of OF: several computers at once, each with its own share of the list)
ONLY={x for x in re.sub(r'[^a-z,]','',os.environ.get('ONLY','').lower()).split(',') if x}   # (a few names only)
num=lambda n:_n(n).replace(' ','-'); cap=lambda s:s[0].upper()+s[1:]; NICK={'49ers':'Niners'}; nick=lambda t:NICK.get(t,t); W={'l':'left','r':'right'}
QS=['Q takes the snap.','Q drops back.','Q, back to pass.','Q, out of the shotgun.','Q looks to throw.']; QR=['Q takes off. He\'s gonna run with it.','Now Q tucks it and runs.','Q\'s gonna keep it himself.']
HM=['Handoff to N, right up the middle.','N on the carry, up the middle.','They give it to N, up the gut.','N takes it, straight ahead.','Handoff to N, inside.']; HS=['Handoff to N, off the D side.','N on the carry, running D.','They give it to N, D side.','N takes it, out to the D.','Handoff to N, going D.']
SIDE={'l':'out to the left','r':'out to the right','m':'over the middle'}; TS=['Throws it S, and it\'s caught by N.','Fires F, complete to N.','Goes G, and N has it.','Quick throw K, caught by N.']; FI={'l':'left side','r':'right side','m':'over the middle'}; GO={'l':'to the left side','r':'to the right side','m':'over the middle'}; KW={'l':'to the left','r':'to the right','m':'over the middle'}
TD={'l':['Throws it deep, down the left side! It\'s caught by N!','Goes deep, down the left sideline, and N has it!'],'r':['Throws it deep, down the right side! It\'s caught by N!','Goes deep, down the right sideline, and N has it!']}
TK=['N brings him down.','N makes the stop.','Brought down by N.','N on the tackle.']; IW=['It\'s N who\'s down.','That\'s N, down on the field.','And it\'s N.']; BK=['N is back in the game.','N is back on the field.']; INJ=['And there\'s an injury on the field.','We\'ve got an injury on the field.']; ORD={1:'First',2:'Second',3:'Third',4:'Fourth'}
def yards(y,v): n=num(y); return ([['He gets just a yard.','Only a yard.'],['Just a couple.','He gets two.']][y-1][v%2] if y<3 else ['He picks up %s.'%n,'He\'ll get about %s.'%n,'That\'s a gain of %s.'%n][v%3] if y<10 else ['He picks up %s.'%n,'That\'s a gain of %s.'%n][v%2])
def down(d,n,v): x='%s and %s'%(ORD[d],num(n)); y=x[0].lower()+x[1:]; return x+'.' if d==1 else [x+'.','That\'ll bring up %s.'%y,'So it\'s %s.'%y,x+' now.'][v%4]
def stat(p,w): m=re.search(r'(-?[\d,.]+) '+w,p.get('line') or ''); return float(m[1].replace(',','')) if m else 0.
def lists(): return json.load(open(A+'w.json'))
WILD=130   # (tenths of a semitone over 100 Hz) a shout that goes higher than this doesn't sound excited anymore, it sounds like his voice breaks
def have(L):   # how often he has each sentence for each team (one where his voice goes way up doesn't count: he'll say it again)
    C={}
    for t,f in L['w'].items():
        j=json.load(open(A+f)); c=collections.Counter()
        for e in j['t']:
            for p in e[6]:
                if p[0]>=0 and not (e[4]==2 and p[5]>WILD) and p[9]<99: c[j['k'][p[0]]]+=1
        C[t]=c
    return C
def weak(L):   # the sentences a play often ends with (where the ball is, the time, the score) that he only has with his voice left hanging: they're said again as the last words of a call, where it comes down by itself
    Q={}
    for t,f in L['w'].items():
        j=json.load(open(A+f)); g={}; Y={}
        for e in j['t']:
            for p in e[6]:
                if p[0]>=0:
                    k=j['k'][p[0]]
                    if k.startswith('s|'+t+'|') or t=='c' and k.split('|')[0] in('s','ck','n'): g[k]=min(g.get(k,9),p[9]/10)
                    if t=='c' and k[:2]=='Y|' and e[4]==2: Y[k]=min(Y.get(k,999),p[5])
        Q[t]=([k for k,v in Y.items() if v>WILD]+sorted([k for k,v in g.items() if v>=1.8],key=lambda k:(not k.startswith('s|own'),abs(int(k.split('|')[-1])-34) if k[0]=='s' else 0,k)))[PART::OF]
    return Q
def stops(L):   # how often he has each sentence with a real stop after it. (One that he only ever said right into the next sounds cut off when he has to wait after it: a kick in the air, a runner who's still going.)
    Q={}
    for t,f in L['w'].items():
        j=json.load(open(A+f)); g=Q[t]=collections.Counter()
        for e in j['t']:
            for i,p in enumerate(e[6]):
                if p[0]>=0: g[j['k'][p[0]]]+=p[9]<99 and (i==len(e[6])-1 or p[6]==1 and p[7]>=110)
    return Q
def words(k,v):   # how one of those goes
    a=k.split('|')
    if a[0]=='s': w='their own' if a[1]=='own' else 'the '+NICK.get(a[1],a[1]); n=num(int(a[2])); return ['They\'re at %s %s.','From %s %s.','Ball\'s at %s %s.'][v%3]%(w,n)
    if a[0]=='n': return cap('%s to %s.'%(num(int(a[1])),num(int(a[2])) if a[2]!='0' else 'nothing'))
    m=int(a[2]); return cap('%s%s to go in %s.'%({'o':'just over ','u':'just under ','n':''}[a[1]],'a minute' if m==1 else num(m)+' minutes','overtime' if a[3]=='5' else 'the %s quarter'%['first','second','third','fourth'][int(a[3])-1]))
def wants(p):
    """the sentences someone like him needs, how many of each, and how much they matter"""
    o=p['pos']; g=max(1,p['g']); k=nz(last(p['n'])); N={}; car=stat(p,'rush yds')/4.3; rec=stat(p,r'rec\b'); att=stat(p,'pass yds')/7.; tk=stat(p,'tackles'); sk=stat(p,'sacks'); it=stat(p,'INT'); ret=stat(p,'return yds'); td=stat(p,'TD')
    def w(x,n,v): N[x]=(n,v)
    if o=='QB' and att>=10: w('q|'+k,10,3.); w('g|'+k,2,1.); w('kn|'+k,1,.3); w('sc|'+k,1,.3)
    if o!='QB' and car>=3:
        for d in 'mlr': w('h|%s|%s'%(k,d),2 if car/g>=6 else 1,.5+car/g)
        w('sc|'+k,1,.2+car/g*.1)
    if o!='QB' and rec>=2:
        for d in 'lrm': w('t|%s|%s'%(k,d),2 if rec/g>=3 else 1,.4+rec/g)
        if rec>=5:
            for d in 'lr': w('x|%s|%s'%(k,d),1,.2+.3*rec/g); o in('WR','TE') and w('T|%s|%s'%(k,d),1,.2+.2*rec/g)
        if rec>=8 or td: w('tc|'+k,1,.2+.1*rec/g); w('sc|'+k,1,.2+.1*rec/g)
    if tk>=6: w('k|'+k,1,.1+.12*tk/g)
    if sk>=1: w('z|'+k,1,.2+sk/g)
    if o in('CB','S') and (it or tk>=20): w('i|'+k,1,.15); w('bu|'+k,1,.15)
    if ret>=40: w('r|'+k,1,.3)
    if o=='PK': w('fk|'+k,3,1.5)
    if o=='P': w('p|'+k,3,1.2)
    if att>=10 or car>=20 or rec>=10: w('iw|'+k,1,.25); w('bk|'+k,1,.2)
    return N
def main(out,before=None):
    P=json.load(open('players.json'))['players']; B={p['id']:p for p in json.load(open(before))['players']} if before and os.path.exists(before) and os.path.getsize(before) else None; now=lambda p:1. if B is None or p['g']>B.get(p['id'],{'g':0})['g'] else .5 if p['pos']=='QB' else .15   # (a quarterback who's been out may be back any week, and he's named on every pass)
    lately=lambda p,s:stat(p,s)/max(1,p['g'])*.01+(stat(p,s)-(stat(B[p['id']],s) if p['id'] in B else 0) if B is not None else 0)
    L=lists(); C=have(L); T=collections.defaultdict(list); [T[p['t']].append(p) for p in P if p['t'] in C]; say=lambda p:spoken(last(p['n']),p['t']); key=lambda p:nz(last(p['n'])); need=[]; copy=collections.defaultdict(set)
    for t,Q in T.items():
        for p in Q:
            for k,(n,v) in wants(p).items():
                if k[:2]=='x|': C[t][k]+=C[t]['xl'+k[1:]]
                if C[t][k]>=n: continue
                other=[u for u in C if u!=t and C[u][k]>=1 and spoken(last(p['n']),u)==spoken(last(p['n']),t)]   # said for someone else with that name
                if other and not C[t][k]: copy[t].add((k,max(other,key=lambda u:C[u][k]))); C[t][k]+=min(n,C[max(other,key=lambda u:C[u][k])][k])
                if C[t][k]<n: need.append((v*now(p)/(1+C[t][k]),t,p,k,n-C[t][k]))
    if ONLY:   # only these players (ONLY="gould,elarmsorr"), at least two sentences each, however little they've played
        need=[z for z in need if z[2] and key(z[2]) in ONLY]; W0=collections.Counter()
        for z in need: W0[z[2]['id']]+=min(5,z[4])
        for t,Q in T.items():
            for p in Q:
                if key(p) not in ONLY: continue
                o=p['pos']; F=['q|'] if o=='QB' else ['fk|'] if o=='PK' else ['p|'] if o=='P' else ['t|%s|m','t|%s|l','t|%s|r'] if o in('WR','TE') else ['h|%s|m','h|%s|l','t|%s|r'] if o in('RB','FB') else ['k|','bu|'] if o in('CB','S') else ['k|']
                F=[f%key(p) if '%' in f else f+key(p) for f in F]; h=sum(C[t][k] for k in C[t] if k.split('|')[1:2]==[key(p)])+W0[p['id']]
                for i in range(max(0,3-h)): need.append((9-i,t,p,F[i%len(F)],1))
    need.sort(key=lambda z:-z[0]); all=len(need); need=need[PART::OF]; O=[]; ct=collections.Counter(); K=weak(L); END=os.environ.get('WHAT')=='endings'; STOP=os.environ.get('WHAT')=='stops'; G=[] if STOP else K.pop('c',[])[:MAX//4 if END else MAX//6]
    def tak(id,seg,mood,own):
        if mood==0 and K.get(id) and seg[-1][0][:2]=='d|' and len(seg)<7: k=K[id].pop(0); seg=seg+[[k,words(k,v('s'))]]
        O.append(dict(id='%s.%d.%d'%(id,DAY,len(O)),seg=seg,mood=mood,val=1,team=id,own=own))
    v=lambda k:(ct.update([k]),ct[k]+DAY)[1]
    best=lambda t,o,s:sorted([p for p in T[t] if p['pos'] in o and stat(p,s)>0],key=lambda p:-lately(p,s))[:4]
    qb=lambda t:(lambda q:['q|'+key(q),QS[v('q')%5].replace('Q',say(q),1)] if q else ['q|','He drops back.'])((best(t,('QB',),'pass yds') or [None])[0])
    ts=lambda p,d:['t|%s|%s'%(key(p),d),TS[v('t')%4].replace('S',SIDE[d],1).replace('F,',FI[d]+',',1).replace('G,',GO[d]+',',1).replace('K,',KW[d]+',',1).replace('N',say(p),1)]
    hs=lambda p,d:['h|%s|%s'%(key(p),d),(HM if d=='m' else HS)[v('h')%5].replace('D',W.get(d,''),1 if d!='m' else 0).replace('N',say(p),1)]
    def rest(y,s=0): s=s or R.choice([1,2,2]); n=10; return [['y|%d'%y,yards(y,v('y'))]]+([['f',R.choice(['That\'s enough for the first down.','That\'ll move the chains.'])],['d|1|10','First and ten.']] if y>=10 else [['d|%d|%d'%(s+1,n-y),down(s+1,n-y,v('d'))]])
    own=lambda t,*Q:{key(q):t for q in Q if q}
    if END:   # only for the endings: ordinary plays of that team's regulars, each with one of those sentences last (the yard lines that come up the most first)
        need=[]; W1={t:list(w) for t,w in K.items()}; K={}
        for i in range(max(map(len,W1.values()),default=0)):
            for t,w in sorted(W1.items()):
                if i>=len(w) or len(O)>=MAX-len(G): continue
                r=best(t,('RB',),'rush yds')[:2]; c=best(t,('WR','TE','RB'),r'rec\b'); q=best(t,('QB',),'pass yds')[:1]; y=R.randint(1,12)
                if r and (i+len(t)+DAY)%2 or not c: p=R.choice(r) if r else None; seg=[hs(p,R.choice('mlr')) if p else ['h||m','They hand it off, up the middle.']]; o=own(t,p)
                else: p=R.choice(c); seg=[qb(t),ts(p,R.choice('lrm'))]; o=own(t,p,*q)
                O.append(dict(id='%s.e%d.%d'%(t,DAY,len(O)),seg=seg+rest(y)+[[w[i],words(w[i],v('s'))]],mood=0,val=1,team=t,own=o,end=1))
    if STOP:   # only the sentences that need a stop after them, each as the last one of a short call
        need=[]; K={}; S=stops(L); Z=[]; add=lambda val,t,seg,o,mood=0: Z.append((val,t,seg,o,mood)); KO=['The %s kick it off.','And the %s will kick it off.','Here\'s the kickoff from the %s.']; XP=['And the extra point is good.','The extra point is good.','The extra point is right down the middle.']
        for i in range(max(0,14-S['c']['ret'])): t=sorted(T)[(i*7+DAY)%len(T)]; add(9-i*.1,'c',[['ko',['And the kick is away.','Here\'s the kickoff.'][i%2]],['ret','Here\'s the return.']],{})
        for i in range(max(0,10-S['c']['up'])): m=R.randint(24,55); add(8-i*.1,'c',[['fd|%d'%m,['It\'s a %s yarder.','This one\'s from %s.'][i%2]%num(m)],['up',['The kick is on the way.','The kick is up.'][i//2%2]]],{},1)
        for i in range(max(0,6-S['c']['scr'])): add(5-i*.1,'c',[['q|','He drops back.'],['scr',['And he\'s gonna run with it.','Now he takes off.','And he tucks it, and runs.'][i%3]]],{})
        for t,Q in T.items():
            for i in range(max(0,3-S[t]['ko|'+t])): add(6-i,t,[['xp',XP[(i+len(t))%3]],['ko|'+t,KO[(i+DAY)%3]%nick(t)]],{})
            for q in Q:
                a=key(q); r=stat(q,r'rec\b')
                if stat(q,'return yds')>=40 or any(k.startswith('r|'+a) and k.count('|')==1 for k in S[t]):
                    for i in range(max(0,2-S[t]['r|'+a])): add((7-i)*now(q)+.5,t,[['ko',['And the kick is away.','Here\'s the kickoff.'][i]],['r|'+a,['%s brings it back.','%s on the return.'][i]%say(q)]],own(t,q))
                if r>=5:
                    for d in 'lrm':
                        if not S[t]['t|%s|%s'%(a,d)]: add((.5+r/max(1,q['g']))*now(q),t,[qb(t),ts(q,d)],own(t,q,*best(t,('QB',),'pass yds')[:1]))
        for t in S:   # downs and big gains he only has chopped off at the end
            for k in [k for k,c in S[t].items() if not c]:
                a=k.split('|'); d=R.choice('lr')
                if a[0]=='d' and len(a)==3 and a[2].isdigit() and a[1] in '1234': add(5.5,t,[['h||'+d,'They hand it off, to the %s side.'%W[d]],['y|%d'%(y:=R.randint(1,9)),yards(y,v('y'))],[k,down(int(a[1]),int(a[2]),v('d'))]],{})
                if a[0]=='Y' and int(a[1])<100: add(5.5,t,[['q|','He drops back.'],['T||'+d,'Goes deep, down the %s side, and it\'s caught!'%W[d]],[k,'That\'s a gain of %s!'%num(int(a[1]))]],{},2)
        Z.sort(key=lambda z:-z[0]); print(len(Z),'sentences that need a stop'); Z=Z[PART::OF][:MAX]
        O=[dict(id='%s.s%d.%d'%(t,DAY,i),seg=g,mood=m,val=1,team=t,own=o,end=1) for i,(v0,t,g,o,m) in enumerate(Z)]
    for val,t,p,k,n in need:
        if len(O)>=MAX-(0 if ONLY else len(G)): break
        a=k.split('|'); f=a[0]; N=say(p); d=a[2] if len(a)>2 else R.choice('lr'); td=['TD|'+t,'Touchdown, %s!'%nick(t)]; sc=['sc|'+a[1],R.choice(['%s scores!','It\'s %s, with the touchdown!'])%N]
        for i in range(min(n,5)):
            y=R.randint(3,14); b=R.randint(8,46); g=['b|%d'%b,'He\'s brought down at the %s.'%num(b)]
            if f=='q': r=best(t,('WR','TE','RB'),r'rec\b'); tak(t,[['q|'+a[1],QS[v('q'+a[1])%5].replace('Q',N,1)]]+([ts(R.choice(r),R.choice('lrm'))] if r else [['t||l','Throws it out to the left, and it\'s caught.']])+rest(y),0,own(t,p,*r))
            elif f=='g': tak(t,[['g|'+a[1],QR[v('g')%3].replace('Q',N,1)]]+rest(y),0,own(t,p))
            elif f=='kn': tak(t,[['kn|'+a[1],N+' takes a knee.'],['d|2|11','Second and eleven.']],0,own(t,p))
            elif f=='h': tak(t,[hs(p,d)]+rest(R.randint(1,12)),0,own(t,p))
            elif f=='t': tak(t,[qb(t),ts(p,d)]+rest(y),0,own(t,p,*best(t,('QB',),'pass yds')[:1]))
            elif f=='x': tak(t,[qb(t),['xl|%s|%s'%(a[1],d),'Throws it %s, looking for %s.'%(SIDE[d],N)],['inc','Incomplete.'],['d|2|10','Second and ten.']],0,own(t,p,*best(t,('QB',),'pass yds')[:1]))
            elif f=='T': y=R.randint(21,44); tak(t,[qb(t),['T|%s|%s'%(a[1],d),TD[d][v('T')%2].replace('N',N,1)],g,['Y|%d'%y,'That\'s a gain of %s!'%num(y)]],2,own(t,p,*best(t,('QB',),'pass yds')[:1]))
            elif f=='tc' or f=='sc' and p['pos'] in('WR','TE'): tak(t,[qb(t),['tt|'+d,'Throws it %s side!'%W[d]],['tc|'+a[1],R.choice(['%s has it!','Caught by %s!'])%N],td,sc],2,own(t,p,*best(t,('QB',),'pass yds')[:1]))
            elif f=='sc': tak(t,[hs(p,d) if p['pos']!='QB' else ['g|'+a[1],QR[0].replace('Q',N,1)],['in','And he\'s in!'],td,sc],2,own(t,p))
            elif f=='k': y=R.randint(1,7); tak(t,[['h||m','They hand it off, up the middle.'],['y|%d'%y,yards(y,v('y'))],['k|'+a[1],TK[v('k')%4].replace('N',N,1)],['d|2|%d'%(10-y),down(2,10-y,v('d'))]],0,own(t,p))
            elif f=='z': y=R.randint(4,10); tak(t,[['q|','He drops back.'],['prs','He\'s in trouble.'],['z|'+a[1],'And he\'s sacked by %s!'%N],['zl|%d'%y,'Loss of %s.'%num(y)],['d|2|%d'%(10+y),down(2,10+y,v('d'))]],1,own(t,p))
            elif f=='i': tak(t,[['q|','He drops back.'],['xl||'+d,'Throws it out to the %s.'%W[d]],['i|'+a[1],R.choice(['And it\'s picked off by %s!','And it\'s intercepted by %s!'])%N],g,['hv|'+t,'The %s have it!'%nick(t)]],2,own(t,p))
            elif f=='bu': tak(t,[['q|','He drops back.'],['xl||'+d,'Throws it out to the %s.'%W[d]],['bu|'+a[1],R.choice(['It\'s broken up by %s.','%s knocks it down.'])%N],['d|2|10','Second and ten.']],0,own(t,p))
            elif f=='r': tak(t,[['ko','And the kick is away.'],['r|'+a[1],R.choice(['%s brings it back.','%s on the return.'])%N],['br|%d'%b,'He\'s brought down at the %s.'%num(b)],['d|1|10','First and ten.']],0,own(t,p))
            elif f=='fk': m=R.randint(24,54); tak(t,[['fk|'+a[1],['%s is on to try the field goal.','Here\'s %s, to try the field goal.','%s will try it.'][v('fk')%3]%N],['fd|%d'%m,'It\'s a %s yarder.'%num(m)],['up','The kick is up.'],['ok','And it\'s good!']],1,own(t,p))
            elif f=='p': tak(t,[['p|'+a[1],['%s punts it away.','%s gets the punt off.','Here\'s the punt, from %s.'][v('p')%3]%N],['fc|%d'%b,'Fair catch, at the %s.'%num(b)],['d|1|10','First and ten.']],0,own(t,p))
            elif f=='iw' or f=='bk': tak(t,[['inj',R.choice(INJ)],['iw|'+a[1],IW[v('iw')%3].replace('N',N,1)],['bk|'+a[1],BK[v('bk')%2].replace('N',N,1)],['d|2|%d'%(m:=R.randint(4,10)),down(2,m,v('d'))]],0,own(t,p))
    for k in ([] if ONLY else G):   # (for every game)
        if k[0]=='Y': d=R.choice('lr'); m=R.randint(11,39); tak('c',[['q|','He drops back.'],['T||'+d,'Goes deep, down the %s side, and it\'s caught!'%W[d]],['b|%d'%m,'They finally get him at the %s!'%num(m)],[k,'That\'s a gain of %s!'%num(int(k[2:]))]],2,{}); continue
        y=R.randint(1,12); O.append(dict(id='c.e%d.%d'%(DAY,len(O)),mood=0,val=1,team='c',own={},end=1,seg=[['h||'+(d:=R.choice('mlr')),{'m':'They hand it off, up the middle.','l':'They hand it off, to the left side.','r':'They hand it off, to the right side.'}[d]]]+rest(y)+[[k,words(k,v('s'))]]))
    seen=set(); O=[o for o in O if not (o['own'] and len(o['own'])<1) and (STOP or not (lambda s:s in seen or seen.add(s))(' '.join(b for _,b in o['seg'])))]   # (each is said in its own way, also when the words are the same)
    json.dump({'say':O,'copy':{t:sorted(map(list,c)) for t,c in copy.items()}},open(out,'w'),ensure_ascii=False,indent=0); print('%d plays to say (of %d sentences missing), %d copied from other teams'%(len(O),sum(z[4] for z in need),sum(map(len,copy.values())))); [print('  ',o['team'],'|',' '.join(b for _,b in o['seg'])) for o in O[:12]]
    if os.environ.get('GITHUB_OUTPUT'): open(os.environ['GITHUB_OUTPUT'],'a').write('record=%d\n'%len(O))
if __name__=='__main__': main(*sys.argv[1:3])
