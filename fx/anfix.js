// His recordings, cleaned up. The hiss is measured in each recording's own quiet moments and taken out, and the high part of his voice, where the small sound file leaves holes and spots that
// come and go, is made again from smooth noise that rises and falls the way his did. x: the sound, fs: its rate -> the same sound, clean.
function anFixer(){
  const N=1024,H=N/2,LG=10,wn=new Float64Array(N),cs=new Float64Array(H),sn=new Float64Array(H),rv=new Uint16Array(N);for(let i=0;i<N;i++){wn[i]=Math.sin(Math.PI*(i+.5)/N);let r=0;for(let b=0;b<LG;b++)r|=(i>>b&1)<<LG-1-b;rv[i]=r;}for(let i=0;i<H;i++){cs[i]=Math.cos(2*Math.PI*i/N);sn[i]=Math.sin(2*Math.PI*i/N);}
  const fft=(a,b)=>{for(let i=0;i<N;i++){const j=rv[i];if(j>i){let t=a[i];a[i]=a[j];a[j]=t;t=b[i];b[i]=b[j];b[j]=t;}}for(let s=1,h=1;s<=LG;s++,h<<=1){const q=N>>s;for(let i=0;i<N;i+=2*h)for(let k=0,w=0;k<h;k++,w+=q){const u=i+k,v=u+h,c=cs[w],d=sn[w],x=a[v]*c+b[v]*d,y=b[v]*c-a[v]*d;a[v]=a[u]-x;b[v]=b[u]-y;a[u]+=x;b[u]+=y;}}};
  let seed=7;const rnd=()=>{seed=seed*16807%2147483647;return seed/2147483647;},gs=()=>Math.sqrt(-2*Math.log(rnd()+1e-12))*Math.cos(6.283185*rnd());
  const two=(x,p,q,A,B)=>{for(let i=0;i<N;i++){A[i]=(x[p+i]||0)*wn[i];B[i]=(x[q+i]||0)*wn[i];}fft(A,B);};   // two stretches at once
  let NS=null,avg=null;const HI=[4500,5000,5600,6200,6900,7700,8600,9500,10700];
  // the hiss as it usually is (Hz, dB), for a recording without a quiet moment
  const T0=[[0,-20],[150,-46],[420,-58],[800,-39],[1300,-42],[1600,-27],[2000,-33],[2500,-41],[3200,-29],[3800,-42],[4500,-54],[5300,-39],[6000,-70],[6800,-32],[7300,-26],[8300,-31],[9300,-40],[10200,-65],[12000,-90]];
  return function(x,fs){const n=x.length,F=Math.ceil((n+N)/H)+1,K=Math.min(H,Math.round(11000*N/fs)),hz=fs/N,R=new Float32Array(F*K),I=new Float32Array(F*K),P=new Float32Array(F*K),A=new Float64Array(N),B=new Float64Array(N);
    for(let t=0;t<F;t+=2){two(x,t*H-H,t*H,A,B);for(let k=1;k<K;k++){const m=N-k,ar=(A[k]+A[m])/2,ai=(B[k]-B[m])/2,br=(B[k]+B[m])/2,bi=(A[m]-A[k])/2;let o=t*K+k;R[o]=ar;I[o]=ai;P[o]=ar*ar+ai*ai;if(t+1<F){o+=K;R[o]=br;I[o]=bi;P[o]=br*br+bi*bi;}}}
    // ---- the hiss, from the quietest twelfth of it ----
    const k0=Math.round(150/hz),en=new Float64Array(F);let mx=0;for(let t=0;t<F;t++){let s=0;for(let k=k0;k<K;k++)s+=P[t*K+k];en[t]=s;if(s>mx)mx=s;}
    const live=[...en.keys()].filter(t=>en[t]>mx*1e-7).sort((a,b)=>en[a]-en[b]),top=en[live[Math.floor(live.length*.95)]]||1,Q=live.slice(0,Math.max(5,Math.floor(live.length/12))).filter(t=>en[t]<top*.0025),Z=new Float64Array(K);
    const sm=(v,r)=>{const o=new Float64Array(K);for(let k=0;k<K;k++){let s=0,c=0;for(let j=Math.max(0,k-r);j<=Math.min(K-1,k+r);j++){s+=v[j];c++;}o[k]=s/c;}return o;};
    if(Q.length>=4){for(const t of Q)for(let k=0;k<K;k++)Z[k]+=P[t*K+k]/Q.length;const s=sm(Z,2);for(let k=0;k<K;k++)Z[k]=s[k];if(!avg)avg=Z.slice();else for(let k=0;k<K;k++)avg[k]=avg[k]*.9+Z[k]*.1;}
    else if(avg)Z.set(avg);else{let j=0;for(let k=0;k<K;k++){const f=k*hz;while(j<T0.length-2&&T0[j+1][0]<f)j++;const u=(f-T0[j][0])/(T0[j+1][0]-T0[j][0]);Z[k]=10**((T0[j][1]+(T0[j+1][1]-T0[j][1])*u)/10);}}
    // ---- taken out, tone by tone ----
    const G=new Float32Array(F*K),gp=new Float64Array(K).fill(1),pp=new Float64Array(K),lo=10**(-26/20),sp=new Float64Array(F),SB=[150,420,800,1300,1900,2600,3400,4400,5600,7000,9000].map(f=>Math.round(f/hz)),sb=new Float64Array(10);
    for(let t=0;t<F;t++){sb.fill(0);let q=0;for(let k=1;k<K;k++){const o=t*K;let s=0,c=0;for(let j=Math.max(1,k-2);j<=Math.min(K-1,k+2);j++){s+=P[o+j];c++;}s/=c;const z=Z[k]+1e-12,gm=s/(z*2.5);let xi=.86*gp[k]*gp[k]*pp[k]+.14*Math.max(gm-1,0),g=Math.max(xi/(1+xi),lo);G[o+k]=g;gp[k]=g;pp[k]=gm;while(q<10&&k>=SB[q+1])q++;if(k>=SB[0]&&q<10)sb[q]+=4.343*Math.log(s/z+1e-6)/(SB[q+1]-SB[q]);}
      // (his voice is somewhere if three of the ten ranges stick out)
      sb.sort();sp[t]=(sb[9]+sb[8]+sb[7])/3;}
    // where there's nothing but hiss, it goes down altogether (it opens a little early and closes gently)
    const op=new Float64Array(F);for(let t=0;t<F;t++){let m=0;for(let j=0;j<2;j++)if(t+j<F)m=Math.max(m,Math.min(1,Math.max(0,(sp[t+j]-3)/5)));op[t]=t?Math.max(m,op[t-1]-.3):m;}
    // ---- the high part ----
    const b=HI.map(f=>Math.min(K,Math.round(f/hz))),M=HI.length-1,E=new Float64Array(F*M),L=new Float64Array(F),ld=new Float64Array(F),zb=[];for(let m=0;m<M;m++){let s=0;for(let k=b[m];k<b[m+1];k++)s+=Z[k];zb.push(s/Math.max(1,b[m+1]-b[m]));}
    for(let t=0;t<F;t++){let q=0;for(let m=0;m<M;m++){let s=0;for(let k=b[m];k<b[m+1];k++)s+=P[t*K+k];s=Math.max(0,s/Math.max(1,b[m+1]-b[m])-1.7*zb[m])+1e-12;E[t*M+m]=s;q+=s;}L[t]=q;}
    // in a vowel the high part is a faint copy of what's just under it (that's how it is in the original recordings); in an s, an f or a t it's what was really there
    const SH=[-14,-19,-22,-25,-28,-31,-34,-37],r0=Math.round(3400/hz),r1=Math.round(4400/hz),l0=Math.round(300/hz),l1=Math.round(3000/hz),RB=new Float64Array(F),mix=new Float64Array(F);{let z=0;for(let k=r0;k<r1;k++)z+=Z[k];const q=new Float64Array(F);for(let t=0;t<F;t++){const o=t*K;let s=0,v=0;for(let k=r0;k<r1;k++)s+=P[o+k];for(let k=l0;k<l1;k++)v+=P[o+k];q[t]=Math.log(Math.max(s-1.5*z,z*.02)/(r1-r0)+1e-12);let h=0;for(let m=0;m<M;m++)h+=E[t*M+m]*(b[m+1]-b[m]);const u=Math.min(1,Math.max(0,(4.343*Math.log(h/(v+1e-9)+1e-9)+27)/11));mix[t]=u*u*(3-2*u);}
      for(let t=0;t<F;t++){let s=0,c=0;for(let j=-2;j<=2;j++){const u=t+j;if(u<0||u>=F)continue;const w=3-Math.abs(j);s+=w*q[u];c+=w;}RB[t]=Math.exp(s/c);}}
    const Ls=new Float64Array(F),Lv=new Float64Array(F);for(let t=0;t<F;t++){Ls[t]=(L[Math.max(0,t-1)]+2*L[t]+L[Math.min(F-1,t+1)])/4;let s=0,c=0;for(let j=-3;j<=3;j++){const u=t+j;if(u<0||u>=F)continue;const w=4-Math.abs(j);s+=w*Math.log(L[u]);c+=w;}Lv[t]=Math.exp(s/c);ld[t]=4.343*Math.log(Ls[t]);}
    const so=Array.from(ld).sort((p,q)=>p-q),hiss=so[Math.floor(F*.97)]-16;
    if(!NS){NS=[];const w=new Float32Array(N+H*98);for(let i=0;i<w.length;i++)w[i]=gs();for(let t=0;t<98;t+=2){two(w,t*H,t*H+H,A,B);const p=new Float32Array(2*H),q=new Float32Array(2*H);for(let k=1;k<H;k++){const m=N-k;p[2*k]=(A[k]+A[m])/2;p[2*k+1]=(B[k]-B[m])/2;q[2*k]=(B[k]+B[m])/2;q[2*k+1]=(A[m]-A[k])/2;}NS.push(p,q);}}
    const ref=N/2,Y=new Float32Array(n+3*N),c0=[];for(let m=0;m<M;m++)c0.push((b[m]+b[m+1]-1)/2);
    const ev=new Float64Array(M),W=7,build=(t,a,e)=>{const o=t*K,g=10**((1-op[t])*-40/20);let tot=0;ev.fill(0);for(let j=Math.max(0,t-W);j<=Math.min(F-1,t+W);j++){const d=(ld[j]-ld[t])/5,w=Math.exp(-d*d-((j-t)/(W*.6))**2)*Math.sqrt(L[j]);tot+=w;for(let m=0;m<M;m++)ev[m]+=w*E[j*M+m]/L[j];}const lv=ld[t]<hiss?Lv[t]:Ls[t];const u=mix[t];for(let m=0;m<M;m++)ev[m]=.5*Math.log((u*ev[m]/tot*lv+(1-u)*RB[t]*10**(SH[m]/10))/ref+1e-15);
      const nz=NS[t%98];let m=0;for(let k=1;k<K;k++){let u=R[o+k]*G[o+k],v=I[o+k]*G[o+k];if(k>=b[0]){while(m<M-2&&k>c0[m+1])m++;const f=Math.max(0,Math.min(1,(k-c0[m])/(c0[m+1]-c0[m]))),s=Math.exp(ev[m]+(ev[m+1]-ev[m])*f),h=Math.min(1,(k-b[0])*hz/500),p=Math.sqrt(1-h),q=Math.sqrt(h)*(k<b[M]?s:0);u=u*p+nz[2*k]*q;v=v*p+nz[2*k+1]*q;}a[k]=u*g;e[k]=v*g;}};
    const a0=new Float64Array(K),e0=new Float64Array(K),a1=new Float64Array(K),e1=new Float64Array(K);
    for(let t=0;t<F;t+=2){build(t,a0,e0);if(t+1<F)build(t+1,a1,e1);else{a1.fill(0);e1.fill(0);}A.fill(0);B.fill(0);for(let k=1;k<K;k++){const m=N-k;A[k]=a0[k]-e1[k];B[k]=e0[k]+a1[k];A[m]=a0[k]+e1[k];B[m]=a1[k]-e0[k];}
      // back again: the same transform with its two halves swapped
      fft(B,A);const p=t*H-H+N;for(let i=0;i<N;i++){const w=wn[i]/N;if(p+i<Y.length)Y[p+i]+=A[i]*w;if(p+H+i<Y.length)Y[p+H+i]+=B[i]*w;}}
    return Y.slice(N,N+n);};}
if(typeof module!=='undefined')module.exports=anFixer;
else{const fix=anFixer();onmessage=e=>{const [id,x,fs]=e.data;let y=null;try{y=fix(x,fs);}catch(q){}postMessage([id,y],y?[y.buffer]:[]);};}   // (it runs beside the page, so nothing on it stutters)
