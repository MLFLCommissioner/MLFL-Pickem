# Brings in the rest of the free ready-made voices (men and characters), to find one with a broadcaster's delivery.
import json,os,shutil
from huggingface_hub import hf_hub_download
def go(run,v):
    os.makedirs('out/voices',exist_ok=True); L=[json.loads(l) for l in open(hf_hub_download('gradium/phonon-voices','voices.jsonl'))]
    for x in L:
        if (x.get('gender') or '').lower()=='male' or not x.get('gender'): shutil.copy(hf_hub_download('gradium/phonon-voices',x['filename']),'out/voices/%s.safetensors'%x['name'].replace(' ','_'))
    print(len(os.listdir('out/voices')))
