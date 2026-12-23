/**
 * Edge Function: ler-exame (cadastro do exame, "Preencher com a IA")
 *
 * POST { files: [{ mime: "application/pdf" | "image/jpeg" | "image/png" | "image/webp", data: <base64> }],
 *        texto?, parte?: "ficha" | "texto",
 *        reserva?: { texto?, fotos?: [{ mime, data }] } }   (texto tirado do PDF no aparelho,
 *        para o Groq, que não lê PDF; só usada se o Gemini falhar)
 *      (Authorization: Bearer <token do usuário>)
 *
 * A IA lê o resultado do exame e devolve { reading: { kind, title, exam_date,
 * place, summary, highlights } | null, provider }. Confere o login e gasta 1
 * da cota diária de IA. NADA é gravado aqui: os arquivos não vão para os
 * logs, e o app só salva depois que a pessoa confere.
 *
 * Segredos: os mesmos de analisar (GEMINI_API_KEY, GROQ_API_KEY,
 * ALLOWED_ORIGINS e opcionais GEMINI_MODEL, GROQ_VISION_MODEL,
 * GEMINI_TIMEOUT_MS, AI_TIMEOUT_MS, AI_DAILY_LIMIT).
 */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { aiFirstOf, AllProvidersFailed } from "../_shared/ai.ts";
import { aiConfigFromEnv } from "../_shared/ai-env.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { parseExamReadPart, parseExamReadRequest, readExam } from "../_shared/exam-read.ts";
import { publishableKey } from "../_shared/supabase-keys.ts";

const env = (name: string) => Deno.env.get(name) || undefined;
const log = {
  error: (msg: string) => console.error(`[ler-exame] ${msg}`),
  info: (msg: string) => console.log(`[ler-exame] ${msg}`),
};

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get("Origin"), env("ALLOWED_ORIGINS"));
  const reply = (status: number, body: Record<string, unknown>) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply(405, { error: "Método não permitido." });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: "Pedido inválido." });
  }
  const input = parseExamReadRequest(body);
  const part = parseExamReadPart(body);
  if (!input) return reply(400, { error: "Arquivos ou texto grandes demais para a IA (até 10 arquivos, ~10 MB no total, ou 60 mil letras de texto)." });

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return reply(401, { error: "Sessão expirada. Entre novamente." });
  const apiKey = publishableKey(env);
  if (!apiKey) return reply(503, { error: "Servidor não configurado." });
  const supabase = createClient(env("SUPABASE_URL")!, apiKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData.user) return reply(401, { error: "Sessão expirada. Entre novamente." });

  const dailyLimit = Number(env("AI_DAILY_LIMIT")) || 30;
  const { data: quotaOk, error: quotaError } = await supabase.rpc("ai_take_quota", { p_limit: dailyLimit });
  if (quotaError) {
    log.error(`cota: ${quotaError.code ?? "erro"}`);
    return reply(500, { error: "Não foi possível ler o exame agora. Tente de novo." });
  }
  if (!quotaOk) return reply(429, { error: "Limite diário de uso da IA atingido. Preencha os campos à mão." });

  // Qual IA tenta primeiro (Ajustes → IA). Consulta separada: sem a coluna, segue com o Gemini.
  const { data: aiPref } = await supabase.from("profiles").select("ai_first").eq("id", userData.user.id).maybeSingle();
  // Transcrever o documento inteiro demora mais: o Gemini ganha até 110 s (a reserva no Groq
  // tem 30 s), dentro dos ~150 s da Edge Function.
  const base = aiConfigFromEnv(env);
  const aiCfg = { ...base, geminiTimeoutMs: Math.max(base.geminiTimeoutMs ?? 0, 110000), first: aiFirstOf(aiPref?.ai_first) };

  try {
    const result = await readExam(input, aiCfg, log, {}, part);
    // Log sem conteúdo (dado de saúde): só se leu, quantos arquivos, tamanho e qual IA.
    const size = input.files.reduce((n, f) => n + f.data.length, 0);
    log.info(`ok parte=${part} leu=${result.reading ? "sim" : "nao"} arquivos=${input.files.length} tamanho=${size} texto=${input.text?.length ?? 0} reserva=${input.backup ? `${input.backup.text?.length ?? 0}+${input.backup.images.length}f` : "nao"} ia=${result.provider}`);
    return reply(200, { reading: result.reading, provider: result.provider });
  } catch (err) {
    if (err instanceof AllProvidersFailed) {
      if (err.notConfigured) return reply(503, { error: "IA não configurada." });
      if (err.rateLimited) return reply(503, { error: "A IA está ocupada agora. Tente de novo em instantes." });
      return reply(502, { error: "A IA não conseguiu ler o exame. Tente de novo ou preencha à mão.", detail: err.summary });
    }
    return reply(502, { error: "A IA não conseguiu ler o exame. Tente de novo ou preencha à mão." });
  }
});
