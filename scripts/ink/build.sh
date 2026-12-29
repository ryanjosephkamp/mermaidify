#!/bin/sh
# Builds the ink networks' arithmetic from net.as.ts with the AssemblyScript compiler, which npx fetches.
cd "$(dirname "$0")" && npx --yes -p assemblyscript@0.28 asc net.as.ts -o ../../public/ink/net.v1.wasm -O3 --enable simd --runtime stub --noAssert --initialMemory 16
