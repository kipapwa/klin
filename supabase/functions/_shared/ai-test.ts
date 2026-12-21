/**
 * "Testar a IA" (Ajustes → IA): chama UMA IA sozinha, sem passar para a
 * reserva, com um relato de exemplo fixo (não é dado de ninguém). Assim dá
 * para ver se o Gemini quebrou mesmo quando o Groq cobre em silêncio.
 *
 * A resposta é sempre um objeto com `ok` (a função responde 200), para o
 * supabase-js não trocar o motivo por "non-2xx status code". O erro mostrado
 * é o de AiError, já sem trechos do pedido (safeDetail).
 */
import {
  type AiConfig,
  AiError,
  type AiResult,
  type Provider,
  structureTextWithGemini,
  structureTextWithGroq,
} from "./ai.ts";

/** Relato de exemplo: o mesmo caminho do registro escrito (JSON no esquema da nota). */
export const AI_TEST_SAMPLE =
  "Teste do aplicativo, exemplo fictício: dor de cabeça leve há dois dias, pior no fim da tarde. " +
  "Melhora com dipirona 500 mg. Sem febre e sem vômitos.";

export interface AiTestResult {
  ok: boolean;
  ia: Provider;
  modelo: string;
  /** Tempo da chamada em milissegundos (0 = nem chamou). */
  ms: number;
  /** Status HTTP da falha; null = rede, tempo esgotado ou resposta inválida. */
  status?: number | null;
  erro?: string;
  titulo?: string;
  resumo?: string;
}

/** `{ ia: "gemini" | "groq" }` → a IA a testar; qualquer outra coisa → null (pedido normal). */
export function parseAiTestRequest(body: unknown): Provider | null {
  const ia = (body as { ia?: unknown } | null)?.ia;
  return ia === "gemini" || ia === "groq" ? ia : null;
}

type Step = (text: string, cfg: AiConfig) => Promise<AiResult>;

export async function runAiTest(
  ia: Provider,
  cfg: AiConfig,
  now: () => number = Date.now,
  steps: Partial<Record<Provider, Step>> = {},
): Promise<AiTestResult> {
  const modelo = ia === "gemini" ? cfg.geminiModel : cfg.groqChatModel;
  const key = ia === "gemini" ? cfg.geminiApiKey : cfg.groqApiKey;
  if (!key) {
    const secret = ia === "gemini" ? "GEMINI_API_KEY" : "GROQ_API_KEY";
    return { ok: false, ia, modelo, ms: 0, status: null, erro: `A chave ${secret} não está nos segredos da função.` };
  }
  const step = steps[ia] ?? (ia === "gemini" ? structureTextWithGemini : structureTextWithGroq);
  const start = now();
  try {
    const r = await step(AI_TEST_SAMPLE, cfg);
    return {
      ok: true,
      ia,
      modelo: r.model,
      ms: Math.max(0, Math.round(now() - start)),
      titulo: r.note.title.slice(0, 120),
      resumo: r.note.chief_complaint.slice(0, 300),
    };
  } catch (err) {
    const e = err instanceof AiError ? err : null;
    const erro = e ? `${e.message}${e.detail ? ` (${e.detail})` : ""}` : "erro inesperado";
    return { ok: false, ia, modelo, ms: Math.max(0, Math.round(now() - start)), status: e?.status ?? null, erro: erro.slice(0, 500) };
  }
}
