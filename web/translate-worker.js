/* Lazy-loaded Tier 2 on-device sentence translator (Bergamot WASM + Cache API).
 * Never fetched or instantiated until the user clicks "translate" when Tier 1
 * (native browser Translator API) is unavailable.
 */

var Module = {};

const MT_CACHE = 'instantdict-mt-v1';
const RUNTIME_BASE = 'https://cdn.jsdelivr.net/npm/@browsermt/bergamot-translator@0.4.9/worker/';
const GLUE_URL = `${RUNTIME_BASE}bergamot-translator-worker.js`;
const WASM_URL = `${RUNTIME_BASE}bergamot-translator-worker.wasm`;
const WASM_RAW_SIZE = 5174294;

// Verified CORS-enabled Bergamot int8 models (served gzipped over the wire).
// Sizes are decompressed byte lengths emitted by fetch() streaming reader.
const MODEL_SPECS = {
    'es-en': {
        totalBytes: 21827106,
        files: {
            model: 'https://bergamot.s3.amazonaws.com/models/esen/model.esen.intgemm.alphas.bin',
            lex: 'https://bergamot.s3.amazonaws.com/models/esen/lex.50.50.esen.s2t.bin',
            vocab: 'https://bergamot.s3.amazonaws.com/models/esen/vocab.esen.spm',
        },
    },
    'fr-en': {
        totalBytes: 26791111,
        files: {
            model: 'https://bergamot.s3.amazonaws.com/models/fren/model.intgemm.alphas.bin',
            lex: 'https://bergamot.s3.amazonaws.com/models/fren/lex.s2t.bin',
            vocab: 'https://bergamot.s3.amazonaws.com/models/fren/vocab.fren.spm',
        },
    },
};

const GEMM_FALLBACK_MAP = {
    int8_prepare_a: 'int8PrepareAFallback',
    int8_prepare_b: 'int8PrepareBFallback',
    int8_prepare_b_from_transposed: 'int8PrepareBFromTransposedFallback',
    int8_prepare_b_from_quantized_transposed: 'int8PrepareBFromQuantizedTransposedFallback',
    int8_prepare_bias: 'int8PrepareBiasFallback',
    int8_multiply_and_add_bias: 'int8MultiplyAndAddBiasFallback',
    int8_select_columns_of_b: 'int8SelectColumnsOfBFallback',
};

let runtimePromise = null;
let service = null;
let loadedPair = null;
let loadedModel = null;
let workChain = Promise.resolve();

async function openMtCache() {
    try {
        if (typeof caches !== 'undefined') return await caches.open(MT_CACHE);
    } catch (_) {}
    return null;
}

const FETCH_STALL_MS = 15000;

async function fetchCachedBytes(url, contentType, onChunk) {
    const cache = await openMtCache();
    if (cache) {
        try {
            const hit = await cache.match(url);
            if (hit && hit.ok) {
                const buf = await hit.arrayBuffer();
                if (onChunk) onChunk(buf.byteLength, true);
                return new Uint8Array(buf);
            }
        } catch (_) {}
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let stallTimer = null;
    const armStallTimer = () => {
        if (stallTimer) clearTimeout(stallTimer);
        if (controller) stallTimer = setTimeout(() => controller.abort(new Error(`Timed out fetching ${url}`)), FETCH_STALL_MS);
    };

    let bytes;
    armStallTimer();
    try {
        const res = await fetch(url, {
            credentials: 'omit',
            ...(controller ? { signal: controller.signal } : {}),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);

        if (res.body && typeof res.body.getReader === 'function') {
            const reader = res.body.getReader();
            const chunks = [];
            let total = 0;
            while (true) {
                armStallTimer();
                const { done, value } = await reader.read();
                if (done) break;
                if (value && value.byteLength) {
                    chunks.push(value);
                    total += value.byteLength;
                    if (onChunk) onChunk(value.byteLength, false);
                }
            }
            bytes = new Uint8Array(total);
            let offset = 0;
            for (const chunk of chunks) {
                bytes.set(chunk, offset);
                offset += chunk.byteLength;
            }
        } else {
            const buf = await res.arrayBuffer();
            bytes = new Uint8Array(buf);
            if (onChunk) onChunk(bytes.byteLength, false);
        }
    } finally {
        if (stallTimer) clearTimeout(stallTimer);
    }

    if (cache) {
        try {
            await cache.put(
                url,
                new Response(bytes, {
                    status: 200,
                    headers: { 'Content-Type': contentType },
                })
            );
        } catch (_) {
            // Quota or private-mode cache failure is non-fatal.
        }
    }
    return bytes;
}

function linkFallbackIntGemm() {
    const imports = {};
    for (const [key, fnName] of Object.entries(GEMM_FALLBACK_MAP)) {
        imports[key] = (...args) => Module.asm[fnName](...args);
    }
    return imports;
}

function ensureRuntime(onChunk) {
    if (runtimePromise) return runtimePromise;
    runtimePromise = (async () => {
        const [jsBytes, wasmBytes] = await Promise.all([
            fetchCachedBytes(GLUE_URL, 'application/javascript'),
            fetchCachedBytes(WASM_URL, 'application/wasm', onChunk),
        ]);

        await new Promise((resolve, reject) => {
            Object.assign(Module, {
                instantiateWasm(info, accept) {
                    WebAssembly.instantiate(wasmBytes, {
                        ...info,
                        wasm_gemm: linkFallbackIntGemm(),
                    })
                        .then(({ instance }) => accept(instance))
                        .catch(reject);
                    return {};
                },
                onRuntimeInitialized() {
                    resolve();
                },
                onAbort(reason) {
                    reject(new Error(`WASM runtime aborted: ${reason}`));
                },
            });

            self.Module = Module;
            const blobUrl = URL.createObjectURL(new Blob([jsBytes], { type: 'application/javascript' }));
            try {
                self.importScripts(blobUrl);
            } catch (err) {
                reject(err);
            } finally {
                URL.revokeObjectURL(blobUrl);
            }
        });

        service = new Module.BlockingService({ cacheSize: 4096 });
        return Module;
    })().catch((err) => {
        runtimePromise = null;
        throw err;
    });
    return runtimePromise;
}

function toAlignedMemory(bytes, alignment) {
    const view = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const mem = new Module.AlignedMemory(view.byteLength, alignment);
    mem.getByteArrayView().set(view);
    return mem;
}

async function ensurePairLoaded(pairKey, notify) {
    const spec = MODEL_SPECS[pairKey];
    if (!spec) throw new Error(`Unsupported translation pair: ${pairKey}`);

    if (loadedPair === pairKey && loadedModel) {
        return loadedModel;
    }

    const needRuntime = !runtimePromise;
    const totalExpected = spec.totalBytes + (needRuntime ? WASM_RAW_SIZE : 0);
    let downloaded = 0;
    let sawNetwork = false;
    let lastEmit = 0;

    const onChunk = (delta, fromCache) => {
        downloaded += delta;
        if (!fromCache) sawNetwork = true;
        const now = Date.now();
        if (sawNetwork && (now - lastEmit > 80 || downloaded >= totalExpected)) {
            lastEmit = now;
            const pct = Math.min(99, Math.max(1, Math.round((downloaded / totalExpected) * 100)));
            notify({ phase: 'downloading', pct });
        }
    };

    notify({ phase: 'loading', pct: 0 });

    const [, modelBytes, lexBytes, vocabBytes] = await Promise.all([
        ensureRuntime(onChunk),
        fetchCachedBytes(spec.files.model, 'application/octet-stream', onChunk),
        fetchCachedBytes(spec.files.lex, 'application/octet-stream', onChunk),
        fetchCachedBytes(spec.files.vocab, 'application/octet-stream', onChunk),
    ]);

    notify({ phase: 'initializing', pct: 100 });

    // Keep peak WASM memory lean (one active model in RAM; all models stay cached in Cache Storage).
    if (loadedModel) {
        try { loadedModel.delete(); } catch (_) {}
        loadedModel = null;
        loadedPair = null;
    }

    const modelMem = toAlignedMemory(modelBytes, 256);
    const lexMem = toAlignedMemory(lexBytes, 64);
    const vocabMem = toAlignedMemory(vocabBytes, 64);
    const vocabs = new Module.AlignedMemoryList();
    vocabs.push_back(vocabMem);

    const yamlConfig = [
        'beam-size: 1',
        'normalize: 1.0',
        'word-penalty: 0',
        'cpu-threads: 0',
        'gemm-precision: int8shiftAlphaAll',
        'skip-cost: true',
        'alignment: soft',
        'quiet: true',
        'quiet-translation: true',
        'max-length-break: 128',
        'mini-batch-words: 1024',
        'workspace: 128',
        'max-length-factor: 2.0',
    ].join('\n') + '\n';

    loadedModel = new Module.TranslationModel(yamlConfig, modelMem, lexMem, vocabs, null);
    loadedPair = pairKey;
    return loadedModel;
}

function runTranslate(model, text) {
    const input = new Module.VectorString();
    input.push_back(text);
    const options = new Module.VectorResponseOptions();
    options.push_back({ alignment: false, html: false, qualityScores: false });
    let responses = null;
    try {
        responses = service.translate(model, input, options);
        return responses.get(0).getTranslatedText();
    } finally {
        if (responses) responses.delete();
        input.delete();
        options.delete();
    }
}

self.addEventListener('message', (event) => {
    const { id, type, from, to, text } = event.data || {};
    if (type !== 'translate') return;

    workChain = workChain.then(async () => {
        try {
            const pairKey = `${from}-${to}`;
            const notify = (p) => self.postMessage({ id, type: 'progress', ...p });
            const model = await ensurePairLoaded(pairKey, notify);
            notify({ phase: 'translating', pct: 100 });
            const translated = runTranslate(model, text);
            self.postMessage({ id, type: 'result', text: translated });
        } catch (err) {
            self.postMessage({
                id,
                type: 'error',
                message: err?.message || String(err),
            });
        }
    });
});
