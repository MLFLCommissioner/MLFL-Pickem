# Records the announcer's new phrases (usually new players' names), one short phrase at a time. Every take is listened to on the spot (judge.py).
# If it isn't right, he says it again; the best take is kept, and one that never comes out right is left out.   record.py <list> <out folder>
import os,re,sys,time,json,numpy as np,soundfile as sf,scipy.signal as ss
H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H); from front import front; from judge import SR,span,judge,after,h32
PRE={'q': 'That brings up second and nine.', 'qk': 'That brings up second and nine.', 'kn': "There's no time remaining.", 'h': 'That brings up second and nine.', 'c': 'Allen looks to throw, goes over the middle,', 'tg': "and it's thrown away,", 'b1': 'He throws it long!', 'b2': 'And the ball is free!', 'sc': "He's at the nine!", 'd': 'And he picks up nine.', 's1': "he's in trouble,", 'bu': 'Allen looks to throw, goes over the middle,', 'r1': 'And the punt is away.', 'k1': 'That brings up fourth and nine.', 'p1': 'That brings up fourth and nine.'}
pre=lambda f:PRE.get(f) or PRE.get(f[:1],'')   # said in front of a phrase that won't come out right on its own, then cut off
def load():
    from huggingface_hub import snapshot_download
    p=snapshot_download('openbmb/VoxCPM2',local_dir='/tmp/vox'); c=json.load(open(p+'/config.json')); c['dtype']='bfloat16' if os.uname().machine=='aarch64' else 'float32'; json.dump(c,open(p+'/config.json','w'))
    from voxcpm import VoxCPM
    return VoxCPM.from_pretrained(p,load_denoiser=False,optimize=False,device='cpu')
if __name__=='__main__':
    import torch
    L=json.load(open(sys.argv[1])); out=sys.argv[2]; os.makedirs(out,exist_ok=True); torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); C=json.load(open(H+'/how.json')); t0=time.time(); m=load(); M=m.tts_model; sr=M.sample_rate; PC=[M.build_prompt_cache(prompt_text=p['text'],prompt_wav_path=H+'/'+p['wav'],reference_wav_path=H+'/'+p['ref']) for p in C['prompts']]; LIM=60*float(os.environ.get('MINUTES','75')); R=[]; print('%d phrases, ready in %.0f s'%(len(L),time.time()-t0),flush=True)
    for q,b in enumerate(L):
        best=None; text=b['text']
        for take in range(7):
            lead=pre(b['id'].rsplit('|',1)[1]) if take>3 else ''; torch.manual_seed((h32(b['id'])+take*7919+int(t0//86400)*101)%2**31)   # (other tries on another day, for a name that didn't come out right)
            try: w=next(M._generate_with_prompt_cache(target_text=(lead+' '+text).strip(),prompt_cache=PC[b['mood']],inference_timesteps=C['steps'],cfg_value=C['cfg'],retry_badcase=True))[0].float().numpy().reshape(-1)
            except Exception as x: print('!!',b['id'],repr(x)[:120],flush=True); continue
            a=ss.resample_poly(w,SR,sr).astype(np.float32) if sr!=SR else w.astype(np.float32)
            if lead:
                x=after(a,lead)
                if x is None: continue
                a=a[int(x*SR):]; w=w[int(x*sr):]
            u,z=span(a); f,why=front(a[int(u*SR):int(z*SR)].astype(float),text)   # something stuck to the front?
            if lead and f>.012: a=a[int((u+f-.004)*SR):]; w=w[int((u+f-.004)*sr):]
            s,d,(x,y)=judge(a,re.sub(r'\{[^}]*\}','@',text) if '{' in text else text,b['name'],b['mood'],C)
            s+=(1.3 if lead else .7) if why else 0
            if best is None or s<best[0]: best=(s,w[int(max(0,x-.06)*sr):int((y+.12)*sr)],d)
            if s<=C['ok']: break
        if best and best[0]<2.6: s,w,d=best; f='%s/%04d.flac'%(out,q); sf.write(f,w*min(1.,.97/max(1e-6,float(np.abs(w).max()))),sr,subtype='PCM_16'); R.append(dict(b,file=f,mark=round(s,2),said=d['said'],rate=d['rate'],mid=d.get('mid'))); json.dump(R,open(out+'/done.json','w'),ensure_ascii=False)
        elif best: print('left out, never came out right:',text,'|',best[2]['said'],flush=True)
        if q%10==9: print('%d of %d, %.0f min'%(q+1,len(L),(time.time()-t0)/60),flush=True)
        if time.time()-t0>LIM: print('out of time; the rest next time',flush=True); break
    json.dump(R,open(out+'/done.json','w'),ensure_ascii=False)
