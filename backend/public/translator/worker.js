/*
 * Runs the free Firefox translator (Bergamot, MPL-2.0) on the user's own phone or computer, off the main thread:
 * English in, Hindi or Gujarati out. No text is sent to this server or to anyone else. See README.md here.
 * A classic worker, because engine.js (as published) is a classic script.
 */
/* global importScripts */
var Module = {};
let ready = null;
const models = new Map();
const STORE = 'kwickly-translator-1';

// The model is too big for some phones' normal web cache, so it is kept in Cache Storage where there is one.
async function load(url) {
  const store = await (self.caches ? caches.open(STORE) : null)?.catch(() => null);
  const kept = await store?.match(url);
  if (kept) return kept;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not load the translator (' + res.status + ')');
  await store?.put(url, res.clone()).catch(() => {});
  return res;
}

async function unpack(url) {
  const res = await load(url);
  return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

const GEMM = {
  int8_prepare_a: 'int8PrepareAFallback',
  int8_prepare_b: 'int8PrepareBFallback',
  int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
  int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
  int8_prepare_bias: 'int8PrepareBiasFallback',
  int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
  int8_select_columns_of_b: 'int8SelectColumnsOfBFallback',
};

function start(base) {
  ready ??= new Promise((resolve, reject) => {
    unpack(base + 'engine-wasm.bin').then((bytes) => {
      Object.assign(Module, {
        instantiateWasm(info, accept) {
          const gemm = Object.fromEntries(Object.entries(GEMM).map(([k, name]) => [k, (...a) => Module.asm[name](...a)]));
          WebAssembly.instantiate(bytes, { ...info, wasm_gemm: gemm }).then(({ instance }) => accept(instance), reject);
          return {};
        },
        onRuntimeInitialized: () => resolve(new Module.BlockingService({ cacheSize: 0 })),
        onAbort: reject,
      });
      importScripts(base + 'engine.js');
    }).catch(reject);
  });
  return ready;
}

function memory(buffer, align) {
  const bytes = new Int8Array(buffer);
  const m = new Module.AlignedMemory(bytes.byteLength, align);
  m.getByteArrayView().set(bytes);
  return m;
}

const CONFIG = `beam-size: 1
normalize: 1.0
word-penalty: 0
cpu-threads: 0
gemm-precision: int8shiftAlphaAll
skip-cost: true
alignment: soft
quiet: true
quiet-translation: true
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
`;

function model(base, lang) {
  if (!models.has(lang)) {
    models.set(lang, Promise.all(['model', 'lex', 'vocab'].map((x) => unpack(`${base}${lang}-${x}.bin`))).then(([m, l, v]) => {
      self.postMessage({ starting: true }); // the files are here, now it takes the memory
      const vocabs = new Module.AlignedMemoryList();
      vocabs.push_back(memory(v, 64));
      return new Module.TranslationModel(CONFIG, memory(m, 256), memory(l, 64), vocabs, null);
    }));
  }
  return models.get(lang);
}

self.onmessage = async ({ data: { id, base, lang, texts } }) => {
  try {
    const service = await start(base);
    const m = await model(base, lang);
    const input = new Module.VectorString();
    const options = new Module.VectorResponseOptions();
    for (const t of texts) {
      input.push_back(t);
      options.push_back({ alignment: false, html: false, qualityScores: false });
    }
    const out = service.translate(m, input, options);
    const result = texts.map((_, i) => out.get(i).getTranslatedText());
    input.delete();
    options.delete();
    out.delete();
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.message) || err) });
  }
};
