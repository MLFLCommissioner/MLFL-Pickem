set -x; R=$PWD; O=$R/out; mkdir -p $O site && cd site
npm pack phonon-tts@0.10.2 >/dev/null && tar xzf phonon-tts-0.10.2.tgz && mv package lib && ls lib
mkdir -p model/voices; H=https://huggingface.co/gradium/phonon-31m-en/resolve/main; for f in config.json tokenizer.json model.q8.gguf; do curl -sSfL -o model/$f $H/$f; done
curl -sSfL -o model/voices/russell.safetensors https://huggingface.co/gradium/phonon-voices/resolve/main/voices/_6Aslh2DxfmnRLmP.safetensors; ls -la model model/voices
cp $R/lab/ios/t.html .; LOG=$O/log.txt; : > $LOG; python3 $R/lab/ios/serve.py 8791 $LOG & sleep 2
sysctl -n machdep.cpu.brand_string hw.ncpu >> $LOG; xcrun simctl list runtimes | tail -8 >> $LOG
wait_for(){ for i in $(seq 1 $2); do grep -q "$1" $LOG && return 0; sleep 2; done; echo "timed out waiting for: $1" >> $LOG; return 1; }
D=$(xcrun simctl list devices available -j | python3 -c "
import json,sys
d=json.load(sys.stdin)['devices']; L=[(k,x['name'],x['udid']) for k,v in d.items() if 'iOS' in k for x in v if x['name'].startswith('iPhone')]
L.sort(key=lambda z:([int(q) for q in z[0].split('iOS-')[1].split('-')],'Pro Max' in z[1],z[1])); print(L[-1][2],L[-1][1].replace(' ','_'),L[-1][0].split('.')[-1])"); echo "phone: $D" >> $LOG; set -- $D
xcrun simctl boot $1; xcrun simctl bootstatus $1 -b | tail -2; sleep 20
xcrun simctl openurl $1 "http://localhost:8791/t.html?p=1"; wait_for 'done 1cpu' 150; xcrun simctl io $1 screenshot $O/phone1.png
xcrun simctl openurl $1 "http://localhost:8791/t.html?p=2"; wait_for 'done 2cpu' 90
xcrun simctl openurl $1 "http://localhost:8791/t.html?p=3&d=auto"; wait_for 'done 3auto' 90; xcrun simctl io $1 screenshot $O/phone2.png
cat $LOG; true
