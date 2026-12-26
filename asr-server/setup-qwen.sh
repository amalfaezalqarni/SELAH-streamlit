#!/usr/bin/env bash
# Builds llama.cpp and downloads Qwen3 4B Instruct 2507 (2.5 GB, Apache 2.0)
# from Docker's official model repository, the exact file SELAH was tested with.
# Needs cmake, a C++ compiler, curl and python3.
# For an NVIDIA GPU, run with CMAKE_FLAGS=-DGGML_CUDA=ON.
set -euo pipefail
cd "$(dirname "$0")"

COMMIT=35999d101cf2233fc54f09c3c8d599da7303ce02
SHA=3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597

if [ ! -d llama.cpp-qwen ]; then
  rm -rf llama.cpp-qwen.part
  mkdir llama.cpp-qwen.part
  curl -fL "https://codeload.github.com/MBZUAI-IFM/llama.cpp/tar.gz/$COMMIT" |
    tar xz --strip-components=1 -C llama.cpp-qwen.part
  mv llama.cpp-qwen.part llama.cpp-qwen
fi
# shellcheck disable=SC2086
cmake -S llama.cpp-qwen -B llama.cpp-qwen/build -DCMAKE_BUILD_TYPE=Release \
  -DLLAMA_BUILD_TESTS=OFF ${CMAKE_FLAGS:-}
cmake --build llama.cpp-qwen/build --target llama-server -j "${JOBS:-4}"

mkdir -p models/qwen
if [ ! -f models/qwen/qwen3-4b.gguf ]; then
  token=$(curl -fsS "https://auth.docker.io/token?service=registry.docker.io&scope=repository:ai/qwen3:pull" |
    python3 -c 'import json, sys; print(json.load(sys.stdin)["token"])')
  curl -fL -C - -H "Authorization: Bearer $token" -o models/qwen/qwen3-4b.part \
    "https://registry-1.docker.io/v2/ai/qwen3/blobs/sha256:$SHA"
  echo "$SHA  models/qwen/qwen3-4b.part" | sha256sum -c -
  mv models/qwen/qwen3-4b.part models/qwen/qwen3-4b.gguf
fi
echo "Ready. Start it with asr-server/start-qwen.sh"
