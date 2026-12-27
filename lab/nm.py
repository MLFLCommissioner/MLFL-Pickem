# Can he say the hard names? Each one is spelled by sound.
import os,time,json,numpy as np,soundfile as sf,torch
from cast import load
from names import SAY
def go(run,v):
    torch.set_num_threads(os.cpu_count()); torch.set_grad_enabled(False); m=load(); sr=m.tts_model.sample_rate; ref,part=v.split('_'); a,b=map(int,part.split('of'))
    N=['Achane','Njoku','Nacua','Skattebo','Shough','Igbinoghene','Odighizuwa','Tuipulotu','Uiagalelei','Doubs','Jeudy','Kmet','Pacheco','Egbuka','Ekeler','Goedert','Freiermuth','Thibodeaux','Penix','Mayer','Oluokun','Iosivas','Juszczyk','Etienne','Boutte','Charbonnet','Kamara','Hoecht','Ebiketie','Onwuzurike','Karlaftis','Hufanga','Jeanty','Moehrig','Zaccheaus','Ezeiruaku','Schwesinger','Emmanwori','Reichard','Borregales']
    for i,n in enumerate(N):
        if i%b!=a-1: continue
        t0=time.time(); torch.manual_seed(7); w=np.asarray(m.generate(text='Handoff to {%s}, up the middle, for five.'%SAY[n],cfg_value=2.0,inference_timesteps=8,reference_wav_path='lab/ref/v%s.wav'%ref),dtype=np.float32).reshape(-1); sf.write('out/nm-%s_%s.flac'%(ref,n),w,sr); print(n,'%.1f s of audio in %.0f s'%(len(w)/sr,time.time()-t0),flush=True)
