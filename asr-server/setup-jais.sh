#!/usr/bin/env bash
# Builds the llama.cpp version that supports Jais-ASR and downloads the model.
# Needs git, cmake, a C++ compiler, curl, about 6 GB of disk and 6 GB of RAM.
# For an NVIDIA GPU, run with CMAKE_FLAGS=-DGGML_CUDA=ON.
set -euo pipefail
cd "$(dirname "$0")"

COMMIT=35999d101cf2233fc54f09c3c8d599da7303ce02
MODEL_REPO=https://huggingface.co/IFM/Jais-ASR-GGUF/resolve/main
DECODER=${JAIS_DECODER:-Jais-ASR-Q4_K_M.gguf}
ENCODER=${JAIS_ENCODER:-mmproj-Jais-ASR-Q6_K.gguf}

if [ ! -d llama.cpp ]; then
  mkdir llama.cpp.part
  curl -fL "https://codeload.github.com/MBZUAI-IFM/llama.cpp/tar.gz/$COMMIT" |
    tar xz --strip-components=1 -C llama.cpp.part
  curl -fL -o jais.patch "$MODEL_REPO/llama.cpp-jais-asr.patch"
  patch -d llama.cpp.part -p1 < jais.patch
  mv llama.cpp.part llama.cpp
fi
# shellcheck disable=SC2086
cmake -S llama.cpp -B llama.cpp/build -DCMAKE_BUILD_TYPE=Release \
  -DLLAMA_BUILD_TESTS=OFF ${CMAKE_FLAGS:-}
cmake --build llama.cpp/build --target llama-server -j "${JOBS:-4}"

mkdir -p models/jais
for file in "$DECODER" "$ENCODER"; do
  if [ ! -f "models/jais/$file" ]; then
    curl -fL -C - -o "models/jais/$file.part" "$MODEL_REPO/$file"
    mv "models/jais/$file.part" "models/jais/$file"
  fi
done
echo "Ready. Start it with asr-server/start-jais.sh"
