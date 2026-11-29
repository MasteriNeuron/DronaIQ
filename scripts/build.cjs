/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS wrapper sets env before loading Next.js */
"use strict";

// Cap native Rust (Rayon) and libuv thread pools before loading Next.js so
// `npm run build` avoids EAGAIN thread exhaustion on NPROC-limited hosts
// while staying cross-platform across Linux, macOS, and Windows.
process.env.RAYON_NUM_THREADS ||= "1";
process.env.UV_THREADPOOL_SIZE ||= "4";

const nextBin = require.resolve("next/dist/bin/next");
process.argv = [process.execPath, nextBin, "build", ...process.argv.slice(2)];
require(nextBin);
