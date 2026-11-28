import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const model = 'onnx-community/multilingual-MiniLMv2-L6-mnli-xnli-ONNX';
const revision = 'ca5daf3d11b6c4b3143b1f4602a2edfb64c3ad7e';
const files = {
  'config.json': '3ebbbdf3c3803649b49715fd169207c0f42c4250dfea5dd304b1d8b8f745852a',
  'tokenizer.json': 'd0091a328b3441d754e481db5a390d7f3b8dabc6016869fd13ba350d23ddc4cd',
  'tokenizer_config.json': '329b7d21f02c6c6c9d358733b03a34a89cd8e4fe36998869a6ab824b98e9bf9d',
  'onnx/model_quantized.onnx': '55614f3c7da74184742eaa0006b978744437aa91de9ba4913db42f94d7844a8f',
};
const assetRoot = fileURLToPath(new URL('../public/local-ai/work-intent/', import.meta.url));
const transformers = fileURLToPath(new URL('../node_modules/@huggingface/transformers/', import.meta.url));

async function sha256(path) {
  const hash = createHash('sha256');
  try {
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest('hex');
  } catch (failure) {
    if (failure.code === 'ENOENT') return undefined;
    throw failure;
  }
}

async function install(target, expectedHash, write) {
  if (await sha256(target) === expectedHash) return;
  await mkdir(dirname(target), { recursive: true });
  const temporary = `${target}.${randomUUID()}.part`;
  try {
    await write(temporary);
    if (await sha256(temporary) !== expectedHash) throw new Error(`SHA-256 mismatch: ${target}`);
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function download(url, temporary) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(15 * 60_000) });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary, { flags: 'wx' }));
  } catch (failure) {
    if (process.platform !== 'win32') throw failure;
    await rm(temporary, { force: true });
    await new Promise((resolve, reject) => {
      const curl = spawn('curl.exe', ['--disable', '--fail', '--silent', '--show-error', '--location', '--proto', '=https',
        '--proto-redir', '=https', '--ssl-revoke-best-effort', '--connect-timeout', '20', '--max-time', '900',
        '--retry', '2', '--output', temporary, '--url', url], { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true });
      curl.once('error', reject);
      curl.once('exit', code => code === 0 ? resolve() : reject(new Error(`curl.exe failed (${code})`, { cause: failure })));
    });
  }
}

const pkg = JSON.parse(await readFile(join(transformers, 'package.json'), 'utf8'));
if (pkg.version !== '4.3.2') throw new Error('Install the locked web dependencies before provisioning AI assets.');
const resolveRuntime = createRequire(join(transformers, 'package.json')).resolve;

for (const [file, expectedHash] of Object.entries(files)) {
  await install(join(assetRoot, 'models', model, file), expectedHash, async temporary => {
    console.log(`Fetching pinned model asset ${file}`);
    await download(`https://huggingface.co/${model}/resolve/${revision}/${file}`, temporary);
  });
}

for (const file of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
  const source = resolveRuntime(`onnxruntime-web/${file}`);
  const expectedHash = await sha256(source);
  if (!expectedHash) throw new Error(`Missing ONNX runtime file: ${file}`);
  await install(join(assetRoot, 'wasm', file), expectedHash, temporary => copyFile(source, temporary));
}

console.log(`Work inbox AI assets verified for ${model}@${revision}.`);
