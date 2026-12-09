// Copies the ONNX Runtime Web (JSEP: WebGPU + WASM) runtime files shipped with
// @huggingface/transformers into public/ort/, so the browser loads them from our
// own origin instead of the default cdn.jsdelivr.net (often unreachable in CN).
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = join(root, 'node_modules', '@huggingface', 'transformers', 'dist');
const outDir = join(root, 'public', 'ort');

const files = ['ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm'];

mkdirSync(outDir, { recursive: true });
for (const file of files) {
  const src = join(distDir, file);
  if (!existsSync(src)) {
    console.error(`[copy-ort-wasm] missing ${src}`);
    process.exit(1);
  }
  copyFileSync(src, join(outDir, file));
}
console.log(`[copy-ort-wasm] copied ${files.length} files -> public/ort/`);
