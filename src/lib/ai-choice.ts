/** Ajustes → IA: regras puras (ordem, textos do resultado do teste). */
export type AiName = "gemini" | "groq";

export const AI_NAMES: AiName[] = ["gemini", "groq"];

export const AI_LABEL: Record<AiName, { name: string; maker: string }> = {
  gemini: { name: "Gemini", maker: "Google" },
  groq: { name: "Groq", maker: "Groq" },
};

export interface AiTestResult {
  ok: boolean;
  ia: AiName;
  modelo: string;
  ms: number;
  status?: number | null;
  erro?: string;
  titulo?: string;
  resumo?: string;
}

/** As duas IAs na ordem em que o app tenta: a escolhida primeiro. */
export function aiOrder(first: AiName): AiName[] {
  return first === "groq" ? ["groq", "gemini"] : ["gemini", "groq"];
}

/** 2300 → "2,3 s"; abaixo de 1 s, em ms. */
export function durationLabel(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
}

/** Motivo curto da falha, para a linha de resultado. */
export function failureLabel(r: AiTestResult): string {
  if (r.ms === 0) return "não configurada";
  if (r.status === 429) return "limite atingido ou ocupada";
  if (typeof r.status === "number" && r.status > 0) return `erro ${r.status}`;
  if (/tempo esgotado|rede/.test(r.erro ?? "")) return "sem resposta (rede ou demorou demais)";
  return "resposta inválida";
}
