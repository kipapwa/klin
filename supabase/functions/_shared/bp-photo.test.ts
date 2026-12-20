import assert from "node:assert/strict";
import { test } from "node:test";
import { AiError, AllProvidersFailed, type AiConfig } from "./ai.ts";
import { BP_PHOTO_PROMPT, MAX_PHOTO_BASE64, parseBpPhotoRequest, readBpPhoto, readBpWithGemini, readBpWithGroq, validateBpPhoto } from "./bp-photo.ts";

const IMG = "A".repeat(200);
const cfg: AiConfig = {
  geminiApiKey: "g",
  geminiModel: "gemini-3.8-flash",
  groqApiKey: "q",
  groqTranscriptionModel: "whisper-large-v3",
  groqChatModel: "openai/gpt-oss-120b",
  groqVisionModel: "qwen/qwen3.8-27b",
  timeoutMs: 5000,
};
const quiet = { error: () => {}, info: () => {} };

test("pedido: só imagem jpeg/png/webp em base64, com limite de tamanho", () => {
  assert.deepEqual(parseBpPhotoRequest({ image: IMG, mime: "image/jpeg" }), { image: IMG, mime: "image/jpeg" });
  assert.equal(parseBpPhotoRequest({ image: IMG, mime: "image/gif" }), null);
  assert.equal(parseBpPhotoRequest({ image: IMG, mime: "audio/webm" }), null);
  assert.equal(parseBpPhotoRequest({ image: "data:image/jpeg;base64," + IMG, mime: "image/jpeg" }), null);
  assert.equal(parseBpPhotoRequest({ image: "AAAA", mime: "image/jpeg" }), null);
  assert.equal(parseBpPhotoRequest({ image: "A".repeat(MAX_PHOTO_BASE64 + 4), mime: "image/png" }), null);
  assert.equal(parseBpPhotoRequest(null), null);
});

test("resposta: números conferidos; foto ilegível ou números sem sentido viram null", () => {
  assert.deepEqual(validateBpPhoto({ readable: true, systolic: 128, diastolic: 82, pulse: 71 }), { systolic: 128, diastolic: 82, pulse: 71 });
  assert.deepEqual(validateBpPhoto({ readable: true, systolic: "135", diastolic: "88", pulse: null }), { systolic: 135, diastolic: 88, pulse: null });
  assert.deepEqual(validateBpPhoto({ readable: true, systolic: 120, diastolic: 80, pulse: 900 }), { systolic: 120, diastolic: 80, pulse: null });
  assert.equal(validateBpPhoto({ readable: false, systolic: 120, diastolic: 80, pulse: 70 }), null);
  assert.equal(validateBpPhoto({ readable: true, systolic: 80, diastolic: 120, pulse: 70 }), null); // invertida
  assert.equal(validateBpPhoto({ readable: true, systolic: 12.5, diastolic: 8, pulse: null }), null);
  assert.equal(validateBpPhoto({ readable: true, systolic: 400, diastolic: 80, pulse: null }), null);
  assert.throws(() => validateBpPhoto("120/80"));
  assert.ok(BP_PHOTO_PROMPT.includes("Não invente"));
});

async function withFetch(fake: (url: string, init: RequestInit) => Response, run: () => Promise<void>) {
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => fake(String(url), init)) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = original;
  }
}

test("Gemini: manda a foto inline com o esquema JSON e lê a resposta", async () => {
  let sent: Record<string, unknown> = {};
  await withFetch(
    (_url, init) => {
      sent = JSON.parse(String(init.body));
      return Response.json({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: '{"readable":true,"systolic":142,"diastolic":91,"pulse":66}' }] } }] });
    },
    async () => {
      const r = await readBpWithGemini({ image: IMG, mime: "image/jpeg" }, cfg);
      assert.deepEqual(r, { reading: { systolic: 142, diastolic: 91, pulse: 66 }, provider: "gemini" });
    },
  );
  const parts = (sent.contents as Array<{ parts: Array<Record<string, unknown>> }>)[0].parts;
  assert.deepEqual(parts[0], { inlineData: { mimeType: "image/jpeg", data: IMG } });
  assert.equal((sent.generationConfig as Record<string, unknown>).responseMimeType, "application/json");
});

test("Groq: imagem como data URL, modo JSON e raciocínio escondido no Qwen", async () => {
  let sent: Record<string, unknown> = {};
  await withFetch(
    (_url, init) => {
      sent = JSON.parse(String(init.body));
      return Response.json({ choices: [{ message: { content: '{"readable":true,"systolic":118,"diastolic":76,"pulse":null}' } }] });
    },
    async () => {
      const r = await readBpWithGroq({ image: IMG, mime: "image/png" }, cfg);
      assert.deepEqual(r.reading, { systolic: 118, diastolic: 76, pulse: null });
    },
  );
  assert.equal(sent.model, "qwen/qwen3.8-27b");
  assert.equal(sent.reasoning_format, "hidden");
  const content = (sent.messages as Array<{ content: Array<Record<string, unknown>> }>)[0].content;
  assert.deepEqual(content[1], { type: "image_url", image_url: { url: `data:image/png;base64,${IMG}` } });
});

test("cadeia: Groq só quando o Gemini falha; 'ilegível' não passa para a reserva", async () => {
  const req = { image: IMG, mime: "image/jpeg" as const };
  let groqCalls = 0;
  const groq = async () => {
    groqCalls++;
    return { reading: { systolic: 120, diastolic: 80, pulse: 70 }, provider: "groq" as const };
  };
  const unreadable = await readBpPhoto(req, cfg, quiet, { gemini: async () => ({ reading: null, provider: "gemini" }), groq });
  assert.equal(unreadable.reading, null);
  assert.equal(groqCalls, 0);
  const fallback = await readBpPhoto(req, cfg, quiet, { gemini: async () => { throw new AiError("gemini", "HTTP 429", 429); }, groq });
  assert.equal(fallback.provider, "groq");
  await assert.rejects(
    readBpPhoto(req, { ...cfg, geminiApiKey: undefined, groqApiKey: undefined }, quiet),
    (e: unknown) => e instanceof AllProvidersFailed && e.notConfigured,
  );
});
