import assert from "node:assert/strict";
import { test } from "node:test";
import { type AiConfig, AiError, aiFirstOf, runChain } from "./ai.ts";
import { AI_TEST_SAMPLE, parseAiTestRequest, runAiTest } from "./ai-test.ts";

const cfg: AiConfig = {
  geminiApiKey: "g",
  geminiModel: "gemini-3.8-flash",
  groqApiKey: "q",
  groqTranscriptionModel: "whisper-large-v3",
  groqChatModel: "openai/gpt-oss-120b",
  timeoutMs: 5000,
};
const silent = { error: () => {}, info: () => {} };
const note = { title: "Cefaleia leve", chief_complaint: "Dor de cabeça há 2 dias" };

test("parseAiTestRequest: só gemini ou groq", () => {
  assert.equal(parseAiTestRequest({ ia: "gemini" }), "gemini");
  assert.equal(parseAiTestRequest({ ia: "groq" }), "groq");
  assert.equal(parseAiTestRequest({ ia: "openai" }), null);
  assert.equal(parseAiTestRequest({ question: "x" }), null);
  assert.equal(parseAiTestRequest(null), null);
});

test("runAiTest: chama só a IA pedida, com o exemplo fixo, e mede o tempo", async () => {
  const seen: string[] = [];
  let t = 1000;
  const r = await runAiTest("groq", cfg, () => (t += 1200), {
    gemini: async () => {
      throw new Error("não deveria chamar o Gemini");
    },
    groq: async (text) => {
      seen.push(text);
      return { note: note as never, provider: "groq", model: "openai/gpt-oss-120b" };
    },
  });
  assert.deepEqual(seen, [AI_TEST_SAMPLE]);
  assert.equal(r.ok, true);
  assert.equal(r.ia, "groq");
  assert.equal(r.ms, 1200);
  assert.equal(r.titulo, "Cefaleia leve");
});

test("runAiTest: falha vira ok=false com status e motivo (sem passar para a reserva)", async () => {
  let groqCalled = false;
  const r = await runAiTest("gemini", cfg, Date.now, {
    gemini: async () => {
      throw new AiError("gemini", "HTTP 429", 429, "RESOURCE_EXHAUSTED quota");
    },
    groq: async () => {
      groqCalled = true;
      throw new Error("x");
    },
  });
  assert.equal(groqCalled, false);
  assert.equal(r.ok, false);
  assert.equal(r.status, 429);
  assert.equal(r.erro, "HTTP 429 (RESOURCE_EXHAUSTED quota)");

  const timeout = await runAiTest("gemini", cfg, Date.now, {
    gemini: async () => {
      throw new AiError("gemini", "tempo esgotado");
    },
  });
  assert.equal(timeout.status, null);
  assert.equal(timeout.erro, "tempo esgotado");
});

test("runAiTest: sem chave nem chama a IA", async () => {
  const r = await runAiTest("gemini", { ...cfg, geminiApiKey: undefined }, Date.now, {
    gemini: async () => {
      throw new Error("não deveria chamar");
    },
  });
  assert.equal(r.ok, false);
  assert.equal(r.ms, 0);
  assert.match(r.erro ?? "", /GEMINI_API_KEY/);
});

test("ordem das IAs: ai_first=groq tenta o Groq primeiro; o resto começa pelo Gemini", async () => {
  assert.equal(aiFirstOf("groq"), "groq");
  assert.equal(aiFirstOf("gemini"), "gemini");
  assert.equal(aiFirstOf(undefined), "gemini");
  assert.equal(aiFirstOf("x"), "gemini");

  const order: string[] = [];
  const calls = {
    gemini: async () => {
      order.push("gemini");
      throw new AiError("gemini", "HTTP 503", 503);
    },
    groq: async () => {
      order.push("groq");
      throw new AiError("groq", "HTTP 503", 503);
    },
  };
  await assert.rejects(runChain({ ...cfg, first: "groq" }, silent, calls));
  assert.deepEqual(order, ["groq", "gemini"]);
  order.length = 0;
  await assert.rejects(runChain(cfg, silent, calls));
  assert.deepEqual(order, ["gemini", "groq"]);
});

test("tempo-limite: Gemini 80 s e Groq 30 s por padrão; segredos mudam", async () => {
  const { aiConfigFromEnv } = await import("./ai-env.ts");
  const none = aiConfigFromEnv(() => undefined);
  assert.equal(none.geminiTimeoutMs, 80000);
  assert.equal(none.timeoutMs, 30000);
  const set = aiConfigFromEnv((n) => ({ GEMINI_TIMEOUT_MS: "100000", AI_TIMEOUT_MS: "20000" })[n]);
  assert.equal(set.geminiTimeoutMs, 100000);
  assert.equal(set.timeoutMs, 20000);
  assert.equal(aiConfigFromEnv((n) => (n === "GEMINI_TIMEOUT_MS" ? "abc" : undefined)).geminiTimeoutMs, 80000);
});
