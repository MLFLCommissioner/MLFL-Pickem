#!/bin/bash
# go.sh <engine>-<which> : sets up one voice engine and records with it
set -eo pipefail
R=$1; E=${R%%-*}; mkdir -p out; export PYTHONUNBUFFERED=1 HF_HUB_DISABLE_PROGRESS_BARS=1
case $E in
  nm2|nm3) uv pip install --system -q torch==2.8.0 --index-url https://download.pytorch.org/whl/cpu; uv pip install --system -q ptts huggingface-hub soundfile 'numpy<2.3' scipy 'transformers<5' cmudict;;
  vo) uv pip install --system -q huggingface-hub;;
  ph) uv pip install --system -q ptts huggingface-hub soundfile numpy;;
  en|pt|say|one|bur|b1|pbp|cast|big|nm|cal|rec|vw) if [ $(uname -m) = aarch64 ]; then export DNNL_DEFAULT_FPMATH_MODE=BF16 THP_MEM_ALLOC_ENABLE=1 LRU_CACHE_CAPACITY=1024; uv pip install --system -q torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cpu; uv pip install --system -q --no-deps voxcpm; uv pip install --system -q 'transformers<5' einops inflect addict huggingface-hub pydantic tqdm simplejson sortedcontainers soundfile librosa safetensors 'modelscope>=1.22' wetext argbind 'numpy<2.3'; else uv pip install --system -q torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cpu; uv pip install --system -q voxcpm torch==2.8.0+cpu torchaudio==2.8.0+cpu 'torchcodec<0.8' --extra-index-url https://download.pytorch.org/whl/cpu --index-strategy unsafe-best-match; fi;;
  vox|vctx) uv pip install --system -q torch==2.8.0 torchaudio==2.8.0 --index-url https://download.pytorch.org/whl/cpu; uv pip install --system -q voxcpm torch==2.8.0+cpu torchaudio==2.8.0+cpu 'torchcodec<0.8' --extra-index-url https://download.pytorch.org/whl/cpu --index-strategy unsafe-best-match;;
  qwen|qclone|qdesign|qctx) uv pip install --system -q torch torchaudio --index-url https://download.pytorch.org/whl/cpu; uv pip install --system -q qwen-tts;;
  ming) uv pip install --system -q torch==2.6.0 torchaudio==2.6.0 --index-url https://download.pytorch.org/whl/cpu; git clone -q --depth 1 https://github.com/inclusionAI/Ming-3.0-tts ming
    sed -i "s/device_type='cuda'/device_type='cpu'/" ming/modeling_bailingmm.py
    P="transformers==4.46.3 accelerate==1.3.0 huggingface_hub<1 numpy<2 soundfile==0.12.1 tqdm loguru x_transformers==2.9.2 diffusers==0.33.0 onnxruntime inflect einops packaging"; uv pip install --system -q $P; uv pip install --system -q pynini==2.1.6.post1 || true;;
esac
if [ $E = rec ] || [ $E = say ]; then uv pip install --system -q sherpa-onnx; [ $E = say ] && uv pip install --system -q swift-f0 onnxruntime; M=sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8; mkdir -p /tmp/ears; [ -s /tmp/ears/$M/tokens.txt ] || curl -sSL https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/$M.tar.bz2 | tar xj -C /tmp/ears; export EARS=/tmp/ears/$M; fi
nproc; free -g | sed -n 2p; lscpu | grep "Model name"
python lab/try.py $R 2>&1 | tee out/$R.log
