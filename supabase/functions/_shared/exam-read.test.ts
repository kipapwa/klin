import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { type AiConfig, AiError } from "./ai.ts";
import { parseExamReadRequest, readExam, readExamWithGroq, validateExamReading, validExamDate } from "./exam-read.ts";

const cfg: AiConfig = {
  geminiApiKey: "g",
  geminiModel: "gemini-3.8-flash",
  groqApiKey: "q",
  groqTranscriptionModel: "whisper-large-v3",
  groqChatModel: "openai/gpt-oss-120b",
  groqVisionModel: "qwen/qwen3.8-27b",
  timeoutMs: 5000,
};
const silent = { error: () => {}, info: () => {} };
const b64 = "A".repeat(200);
const NOW = new Date("2026-12-21T12:00:00Z");

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("pedido: 1 a 10 arquivos PDF/foto em base64, com limite total", () => {
  assert.deepEqual(parseExamReadRequest({ files: [{ mime: "application/pdf", data: b64 }] }), [{ mime: "application/pdf", data: b64 }]);
  assert.equal(parseExamReadRequest({ files: [] }), null);
  assert.equal(parseExamReadRequest({ files: [{ mime: "image/gif", data: b64 }] }), null);
  assert.equal(parseExamReadRequest({ files: [{ mime: "image/jpeg", data: "não é base64!" + b64 }] }), null);
  assert.equal(parseExamReadRequest({ files: Array.from({ length: 11 }, () => ({ mime: "image/jpeg", data: b64 })) }), null);
  assert.equal(parseExamReadRequest({ files: [{ mime: "application/pdf", data: "A".repeat(14_000_004) }] }), null);
  assert.equal(parseExamReadRequest(null), null);
});

test("data do exame: formato, dia real, de 1900 até amanhã", () => {
  assert.equal(validExamDate("2026-12-10", NOW), "2026-12-10");
  assert.equal(validExamDate("2026-02-30", NOW), null);
  assert.equal(validExamDate("10/12/2026", NOW), null);
  assert.equal(validExamDate("2027-01-05", NOW), null);
  assert.equal(validExamDate("1899-12-31", NOW), null);
});

test("leitura: corta, limpa e confere; ilegível vira null; lixo lança", () => {
  const r = validateExamReading(
    {
      readable: true,
      kind: "lab",
      title: "  Hemograma completo ",
      exam_date: "2026-12-10",
      place: "Laboratório Central",
      summary: "Hemograma dentro da referência, exceto a glicose.",
      highlights: ["Glicose: 112 mg/dL (referência: 70 a 99) — acima", "", 5],
      markdown: "## Glicose\r\n\n\n\n| Exame | Resultado |\n|---|---|\n| Glicose <b>jejum</b> | 112 mg/dL |<script>x</script>",
    },
    NOW,
  );
  assert.deepEqual(r, {
    kind: "lab",
    title: "Hemograma completo",
    exam_date: "2026-12-10",
    place: "Laboratório Central",
    summary: "Hemograma dentro da referência, exceto a glicose.",
    highlights: ["Glicose: 112 mg/dL (referência: 70 a 99) — acima"],
    markdown: "## Glicose\n\n| Exame | Resultado |\n|---|---|\n| Glicose jejum | 112 mg/dL |x",
  });
  assert.equal(validateExamReading({ readable: true, title: null, summary: null, markdown: "## Laudo\nNormal." }, NOW)?.title, "Exame");
  assert.equal(validateExamReading({ readable: false }), null);
  assert.equal(validateExamReading({ readable: true, title: "", summary: null }), null);
  assert.equal(validateExamReading({ readable: true, kind: "x", title: "Laudo", summary: null }, NOW)?.kind, "other");
  assert.throws(() => validateExamReading("texto"));
});

test("Gemini recebe todos os arquivos inline com o esquema", async () => {
  const sent: Array<Record<string, unknown>> = [];
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    const out = JSON.stringify({ readable: true, kind: "imaging", title: "Ultrassom", exam_date: null, place: null, summary: "Normal.", highlights: [] });
    return new Response(JSON.stringify({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: out }] } }] }), { status: 200 });
  }) as typeof fetch;
  const r = await readExam(
    [
      { mime: "application/pdf", data: b64 },
      { mime: "image/jpeg", data: b64 },
    ],
    cfg,
    silent,
  );
  assert.equal(r.provider, "gemini");
  assert.equal(r.reading?.title, "Ultrassom");
  const parts = (sent[0].contents as Array<{ parts: Array<Record<string, unknown>> }>)[0].parts;
  assert.equal(parts.filter((p) => p.inlineData).length, 2);
  assert.ok((sent[0].generationConfig as Record<string, unknown>).responseJsonSchema);
});

test("reserva no Groq: só fotos (PDF fica só com o Gemini); ilegível não passa para a reserva", async () => {
  await assert.rejects(readExamWithGroq([{ mime: "application/pdf", data: b64 }], cfg), (e: AiError) => e.message === "não lê PDF");
  await assert.rejects(
    readExamWithGroq(Array.from({ length: 6 }, () => ({ mime: "image/jpeg" as const, data: b64 })), cfg),
    (e: AiError) => e.message === "fotos demais para a reserva",
  );

  let groq = 0;
  const r = await readExam([{ mime: "image/jpeg", data: b64 }], cfg, silent, {
    gemini: async () => ({ reading: null, provider: "gemini" }),
    groq: async () => {
      groq++;
      return { reading: null, provider: "groq" };
    },
  });
  assert.equal(r.reading, null);
  assert.equal(groq, 0);

  const fallback = await readExam([{ mime: "image/jpeg", data: b64 }], cfg, silent, {
    gemini: async () => {
      throw new AiError("gemini", "HTTP 503", 503);
    },
    groq: async () => ({ reading: { kind: "lab", title: "Urina", exam_date: null, place: null, summary: "ok", highlights: [], markdown: null }, provider: "groq" }),
  });
  assert.equal(fallback.provider, "groq");
});
