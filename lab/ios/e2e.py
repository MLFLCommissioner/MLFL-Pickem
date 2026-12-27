# The announcer on a (simulated) iPhone, tapped the way a person would.
import sys,time,json,os,base64
from selenium import webdriver
from selenium.webdriver.safari.options import Options
from selenium.webdriver.common.by import By
udid,log,out=sys.argv[1:4]; U='http://localhost:8791/'
def L(*a): x=' '.join(str(q) for q in a); print(x,flush=True); open(log,'a').write(time.strftime('%H:%M:%S ')+x+'\n')
o=Options(); o.set_capability('platformName','iOS'); o.set_capability('safari:useSimulator',True); o.set_capability('safari:deviceUDID',udid)
d=webdriver.Safari(options=o); d.set_script_timeout(120); L('driver',d.capabilities.get('platformName'),d.capabilities.get('browserVersion'),d.capabilities.get('safari:deviceName'))
J=d.execute_script
d.get(U+'teams.json'); J("localStorage.setItem('mlfl.announcer','1');localStorage.setItem('mlfl.adsOff','1');"); d.get(U+'index.html'); time.sleep(6)
J("window.__e=[];addEventListener('error',e=>__e.push(e.message));addEventListener('unhandledrejection',e=>__e.push('rej '+(e.reason&&e.reason.message||e.reason)));const w=console.warn;console.warn=function(){__e.push('warn '+[...arguments].join(' '));w.apply(console,arguments);};")
L('page',J("return [document.title,innerWidth,typeof anOk,anOk(),devicePixelRatio].join(' ')")); d.save_screenshot(out+'/e1.png')
J("S.me=S.me||'tyler';const b=document.createElement('button');b.dataset.act='stopen';document.body.appendChild(b);b.click();b.remove();"); time.sleep(1.5); d.save_screenshot(out+'/e2.png')
row=lambda:J("const e=document.querySelector('.dialog.st [data-k=\"ann\"]');return e?e.querySelector('small').textContent+' ['+e.getAttribute('aria-checked')+']':'no row'"); L('before',row())
d.find_element(By.CSS_SELECTOR,'.dialog.st [data-k="ann"]').click(); t0=time.time(); last='';hi=False
while time.time()-t0<90:
    r=row(); q=J("return [AN.pg,!!AN.tts,AN.ctx&&AN.ctx.state,AN.q.filter(x=>x.e>AN.ctx.currentTime).length,AN.sp&&AN.sp.toFixed(1)].join(' ')")
    if r!=last: last=r; L('  +%.1f'%(time.time()-t0),r,'|',q)
    p=q.split()
    if p[1]=='true' and p[3]!='0': L('  +%.1f says hello'%(time.time()-t0),q); hi=True; break
    time.sleep(.15)
L('hello:',hi,'errors',J("return JSON.stringify(__e)")); time.sleep(4)
J("const b=document.createElement('button');b.dataset.act='mclose';document.body.appendChild(b);b.click();b.remove();"); time.sleep(.6)
J("fmDemoOpen()"); st=''; t0=time.time()
while st!='on' and time.time()-t0<40: time.sleep(.2); st=J("return AN.st")
L('demo ready after %.1f s'%(time.time()-t0),st,J("return AN.ctx.state+' '+AN.ctx.sampleRate+' '+(AN.ctx.outputLatency||0)")); time.sleep(1); d.save_screenshot(out+'/e3.png')
J("const c=AN.ctx,n=c.createScriptProcessor(4096,2,2);window.__pcm=[];n.onaudioprocess=e=>{__pcm.push([e.playbackTime,new Float32Array(e.inputBuffer.getChannelData(0))]);};AN.out.connect(n);n.connect(c.destination);window.__fr=[];let z=0;(function f(t){if(z)__fr.push(t-z);z=t;requestAnimationFrame(f);})(0);")
B=d.find_elements(By.CSS_SELECTOR,'#fmdemo .fmdq .pill'); names=[b.text for b in B]; L(names)
for i,(b,n) in enumerate(zip(B,names)):
    J("__pcm.length=0;__fr.length=0;window.__b=AN.say&&AN.say.t;"); J("arguments[0].scrollIntoView({block:'center'})",b); b.click(); info=None; t0=time.time()
    while not info and time.time()-t0<14:
        time.sleep(.15); info=J("const c=document.querySelector('.fmdb')._fm;return c&&c.talk&&AN.say&&AN.say.t!==__b?{ms:AN.say.ms,talk:c.talk}:null")
    if not info: L(n,'nothing',J("return [AN.st,AN.on,AN.busy,AN.sp].join(' ')")); continue
    if i in (3,13): time.sleep(3.2); d.save_screenshot(out+'/e4_%d.png'%i)
    time.sleep(max(2,info['talk']+1)); r=J("const C=AN.say,c=document.querySelector('.fmdb')._fm;const fr=__fr.slice(5).sort((a,b)=>a-b);return {n:arguments[0],ms:C.ms,base:C.base,end:C.end,U:C.U.map(u=>[u.t,u.D,u.s.b.x]),ev:C.P.ev.map(e=>[e.e,e.t]),t:__pcm.length?__pcm[0][0]:0,sr:AN.ctx.sampleRate,sp:AN.sp,fps:fr.length?1000/fr[fr.length>>1]:0,slow:fr.length?fr[Math.floor(fr.length*.98)]:0}",n)
    L('#',n,'made in %d ms, talks %.1f s, speed %.1fx, %.0f frames a second (slowest 2%%: %.0f ms)'%(r['ms'],r['end'],r['sp'],r['fps'],r['slow'])); L('   ',' '.join('%.1f “%s”'%(u[0],u[2]) for u in r['U']))
    J("const n=__pcm.reduce((a,x)=>a+x[1].length,0),o=new Float32Array(n);let i=0;__pcm.forEach(x=>{o.set(x[1],i);i+=x[1].length;});fetch('/pcm?n='+arguments[0],{method:'POST',body:o.buffer})",'say_%02d.f32'%i); json.dump(r,open(out+'/say_%02d.json'%i,'w')); time.sleep(.8)
L('errors',J("return JSON.stringify(__e)")); d.quit()
