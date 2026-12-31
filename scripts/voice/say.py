# Says the plays on the list in the announcer's voice, one whole call at a time, and listens to each one on the spot (grade.py): if it isn't right he says
# it again, and the best one is kept. Names that are written out in phrases.py are listened to by themselves (hear.py): one that comes out wrong is said again,
# up to six times. It also finds where each sentence really ends.   say.py <list> <out folder>
import os,sys,json,time,zlib,numpy as np,soundfile as sf,scipy.signal as ss
H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H)
P0="Handoff to Gibbs, right up the middle, and he picks up five. Second and five, at the twenty-nine."   # what he says in say.flac: he goes on from there, in the same tone
BIG='(live radio play-by-play, excited, voice rising with a big play)'
def load():
    from huggingface_hub import snapshot_download
    p=snapshot_download('openbmb/VoxCPM2',local_dir='/tmp/vox'); c=json.load(open(p+'/config.json')); c['dtype']='bfloat16' if os.uname().machine=='aarch64' else 'float32'; json.dump(c,open(p+'/config.json','w'))
    from voxcpm import VoxCPM
    return VoxCPM.from_pretrained(p,load_denoiser=False,optimize=False,device='cpu')
if __name__=='__main__':
    import torch; from grade import grade,again; from cutter import dead
    L=json.load(open(sys.argv[1]))['say']; out=sys.argv[2]; os.makedirs(out,exist_ok=True); torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); t0=time.time(); LIM=60*float(os.environ.get('MINUTES','80')); m=load(); M=m.tts_model; sr=M.sample_rate; PC=M.build_prompt_cache(prompt_text=P0,prompt_wav_path=H+'/say.flac',reference_wav_path=H+'/voice.flac'); R=[]; print('%d plays, ready in %.0f s'%(len(L),time.time()-t0),flush=True)
    try: from hear import Ear; ear=Ear()
    except Exception as e: ear=None; print('no name check today:',repr(e)[:200],flush=True)
    for q,t in enumerate(L):
        x=' '.join(b for _,b in t['seg']); best=None
        for k in range(6):
            if k>=(5 if t.get('end') else 3) and best and best[3]<=.3: break   # (more tries than that only for a name that isn't right yet)
            torch.manual_seed(zlib.crc32(('%s#%d'%(t['id'],k)).encode())%2**31)
            try:
                if t['mood']==2: w=np.asarray(m.generate(text=BIG+x,cfg_value=2.0,inference_timesteps=10,reference_wav_path=H+'/voice.flac'),dtype=np.float32).reshape(-1)
                else: w=next(M._generate_with_prompt_cache(target_text=x,prompt_cache=PC,inference_timesteps=10,cfg_value=2.0,retry_badcase=True))[0].float().numpy().reshape(-1)
                a=(ss.resample_poly(w,24000,sr) if sr!=24000 else w).astype(np.float32); r=grade(a,t['seg'],t['mood'])
            except Exception as e: print('!!',t['id'],repr(e)[:160],flush=True); continue
            # which try is kept: also the one where no shout goes so high that his voice seems to break, and, if the call ends on where the ball is (or the time, the score), where it comes down there
            z=r['s']+(.3*sum(max(0,x[0]-12.5) for x in r['tone'] if x) if t['mood']==2 else 0)+((1. if t.get('end') else .5)*max(0,r['ends'][-1]-1) if t['seg'][-1][0].split('|')[0] in('s','ck','n') else 0)
            P=r['parts'][-1] if r['parts'] else [None]*2; r['dead']=P[0] is not None and P[1] is not None and dead(a,P[0],P[1],t['seg'][-1][1]); z+=1.5*r['dead']   # (a last word that's chopped off: rather another try)
            r['names']=[None]*len(t['seg'])
            try:
                if ear and len(r['parts'])==len(t['seg']): r['names']=ear.names(a,24000,t['seg'],r['parts'])
            except Exception as e: print('!! listening',repr(e)[:160],flush=True)
            bad=max([v for v in r['names'] if v is not None],default=0); z+=5*max(0,bad-.3)
            if best is None or z<best[2]: best=(r,a,z,bad)
            if z<=.8 and bad<=.3: break
        if best:
            r,a,_,bad=best
            try:
                if ear and len(r['parts'])==len(t['seg']) and ear.ends(a,24000,t['seg'],r['parts'],r['cut']): again(a,t['seg'],t['mood'],r)
            except Exception as e: print('!! ends',repr(e)[:160],flush=True)
            f='%s/%03d.flac'%(out,q); sf.write(f,a*min(1.,.97/max(1e-6,float(np.abs(a).max()))),24000,subtype='PCM_16'); R.append(dict(t,file=f,**{k:r[k] for k in('s','parts','tone','cut','ends','mid','why','said','dead','names')})); json.dump(R,open(out+'/done.json','w'),ensure_ascii=False,default=float)
            if r['s']>2: print('not right:',x,'|',r['said'],r['why'],flush=True)
            if bad>.3: print('name still off (%.2f, %d tries):'%(bad,k+1),x,flush=True)
        if q%10==9: print('%d of %d, %.0f min'%(q+1,len(L),(time.time()-t0)/60),flush=True)
        if time.time()-t0>LIM: print('out of time; the rest next time',flush=True); break
