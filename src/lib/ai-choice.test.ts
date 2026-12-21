import assert from "node:assert/strict";
import { test } from "node:test";
import { aiOrder, durationLabel, failureLabel } from "./ai-choice.ts";

test("ordem: a escolhida primeiro", () => {
  assert.deepEqual(aiOrder("gemini"), ["gemini", "groq"]);
  assert.deepEqual(aiOrder("groq"), ["groq", "gemini"]);
});

test("tempo e motivo da falha", () => {
  assert.equal(durationLabel(2300), "2,3 s");
  assert.equal(durationLabel(640), "640 ms");
  const base = { ok: false, ia: "gemini" as const, modelo: "m", ms: 900 };
  assert.equal(failureLabel({ ...base, ms: 0, erro: "A chave GEMINI_API_KEY não está nos segredos da função." }), "não configurada");
  assert.equal(failureLabel({ ...base, status: 429 }), "limite atingido ou ocupada");
  assert.equal(failureLabel({ ...base, status: 404 }), "erro 404");
  assert.equal(failureLabel({ ...base, status: null, erro: "tempo esgotado" }), "sem resposta (rede ou demorou demais)");
  assert.equal(failureLabel({ ...base, status: null, erro: "JSON inválido ou sem conteúdo" }), "resposta inválida");
});
