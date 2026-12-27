set -x; R=$PWD; O=$R/out; mkdir -p $O site && cd site && tar xzf $R/lab/ios/site.tgz && mkdir -p av/v1/wasm av/v1/gpu /tmp/lib /tmp/model
(cd /tmp/lib && npm pack phonon-tts@0.10.2 >/dev/null && tar xzf phonon-tts-0.10.2.tgz); P=/tmp/lib/package; cp $P/{index,hub,wav,client,stt,fetch,worker,device,threads,simd}.js av/v1/; cp $P/gpu/*.js av/v1/gpu/; cp $P/wasm/phonon_tts.js $P/wasm/*.wasm av/v1/wasm/
H=https://huggingface.co/gradium/phonon-31m-en/resolve/main; for f in config.json tokenizer.json model.q8.gguf; do curl -sSfL -o /tmp/model/$f $H/$f; done; cp /tmp/model/*.json av/v1/; curl -sSfL -o av/v1/russell.safetensors https://huggingface.co/gradium/phonon-voices/resolve/main/voices/_6Aslh2DxfmnRLmP.safetensors
python3 - <<'P'
b=open('/tmp/model/model.q8.gguf','rb').read(); n=8; z=-(-len(b)//n)
for i in range(n): open('av/v1/voice.%d.bin'%i,'wb').write(b[i*z:(i+1)*z])
P
LOG=$O/log.txt; : > $LOG; python3 $R/lab/ios/serve.py 8791 $LOG & sleep 2
pip3 install -q --break-system-packages selenium; sudo safaridriver --enable
D=$(xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']; L=[(k,x['name'],x['udid']) for k,v in d.items() if 'iOS' in k for x in v if x['name'].startswith('iPhone')]
L.sort(key=lambda z:([int(q) for q in z[0].split('iOS-')[1].split('-')],'Pro Max' in z[1],z[1])); print(L[-1][2],L[-1][1].replace(' ','_'),L[-1][0].split('.')[-1])"); echo "phone: $D" >> $LOG; set -- $D
xcrun simctl boot $1; xcrun simctl bootstatus $1 -b | tail -2; open -a Simulator; sleep 25
python3 $R/lab/ios/e2e.py $1 $LOG $O 2>&1 | tee $O/e2e.log || true
xcrun simctl io $1 screenshot $O/last.png; which ffmpeg || brew install -q ffmpeg; for f in $O/say_*.f32; do ffmpeg -v error -y -f f32le -ar $(python3 -c "import json;print(int(json.load(open('${f%.f32}.json'))['sr']))") -ac 1 -i $f -c:a libopus -b:a 96k ${f%.f32}.ogg; rm $f; done; cat $LOG; true
