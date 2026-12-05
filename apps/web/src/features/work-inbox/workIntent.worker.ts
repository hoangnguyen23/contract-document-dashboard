import { env, pipeline } from '@huggingface/transformers';
import { workIntentLabels, type IntentReply, type IntentRequest, type WorkIntent } from './workIntentTypes';

const model = 'onnx-community/multilingual-MiniLMv2-L6-mnli-xnli-ONNX';
const assets = new URL(`${import.meta.env.BASE_URL}local-ai/work-intent/`, self.location.origin);
const channel = globalThis as unknown as Pick<Worker, 'onmessage' | 'postMessage'>;
const modelLabels = Object.values(workIntentLabels);
const assetFetch = self.fetch.bind(self);

function fetchLocalAsset(input: string | URL, init?: RequestInit) {
  const url = new URL(input, self.location.href);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(assets.pathname)) {
    return Promise.reject(new Error('AI asset must be served by the application.'));
  }
  return assetFetch(url, { ...init, credentials: 'omit', mode: 'same-origin', redirect: 'error' });
}

async function loadClassifier() {
  env.allowLocalModels = true;
  env.allowRemoteModels = false;
  // Local metadata discovery skips absolute HTTP URLs, including same-origin ones.
  env.localModelPath = new URL('models/', assets).pathname;
  env.fetch = fetchLocalAsset;
  env.useWasmCache = false;

  const wasm = env.backends.onnx.wasm;
  if (!wasm) throw new Error('ONNX CPU runtime is unavailable.');
  const [module, binary] = await Promise.all([
    fetchLocalAsset(new URL('wasm/ort-wasm-simd-threaded.mjs', assets)),
    fetchLocalAsset(new URL('wasm/ort-wasm-simd-threaded.wasm', assets)),
  ]);
  if (!module.ok || !binary.ok) throw new Error('The local ONNX runtime assets are unavailable.');
  wasm.numThreads = 1;
  wasm.proxy = false;
  wasm.wasmBinary = await binary.arrayBuffer();
  const factoryUrl = URL.createObjectURL(new Blob([await module.arrayBuffer()], { type: 'text/javascript' }));
  try {
    wasm.wasmPaths = { mjs: factoryUrl };
    return await pipeline('zero-shot-classification', model, { device: 'wasm', dtype: 'q8', local_files_only: true });
  } finally {
    URL.revokeObjectURL(factoryUrl);
  }
}

let classifier: ReturnType<typeof loadClassifier> | undefined;

channel.onmessage = async (event: MessageEvent<IntentRequest>) => {
  const { id, question } = event.data;
  function reply(message: IntentReply) { channel.postMessage(message); }
  if (typeof question !== 'string' || !question.trim() || question.length > 160) {
    reply({ id, kind: 'unsupported' });
    return;
  }

  try {
    classifier ??= loadClassifier();
    const classify = await classifier;
    const { labels, scores } = await classify(question, modelLabels, { hypothesis_template: 'Câu này hỏi về {}.' });
    const [first, second] = scores;
    const match = Object.entries(workIntentLabels).find(([, label]) => label === labels[0])?.[0];
    if (!match || match === 'unsupported' || !Number.isFinite(first) || !Number.isFinite(second) || first < 0.65 || first - second < 0.2) {
      reply({ id, kind: 'unsupported' });
      return;
    }
    reply({ id, kind: 'suggestion', intent: match as WorkIntent });
  } catch {
    reply({ id, kind: 'error' });
  }
};
