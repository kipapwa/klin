/**
 * Edge Function: ler-pressao (aba Pressão, "Ler da foto do aparelho")
 *
 * POST { image: <base64 sem o prefixo data:>, mime: "image/jpeg" | "image/png" | "image/webp" }
 *      (Authorization: Bearer <token do usuário>)
 *
 * A IA lê o visor do aparelho de pressão e devolve { reading: { systolic,
 * diastolic, pulse } | null, provider }. Confere o login e gasta 1 da cota
 * diária de IA. NADA é gravado: a foto não vai para o Storage nem para os
 * logs, e a medição só é salva pelo app depois que a pessoa confere.
 *
 * Segredos: os mesmos de analisar (GEMINI_API_KEY, GROQ_API_KEY,
 * ALLOWED_ORIGINS e opcionais GEMINI_MODEL, GROQ_VISION_MODEL, AI_TIMEOUT_MS,
 * AI_DAILY_LIMIT).
 */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { aiFirstOf, AllProvidersFailed } from "../_shared/ai.ts";
import { aiConfigFromEnv } from "../_shared/ai-env.ts";
import { parseBpPhotoRequest, readBpPhoto } from "../_shared/bp-photo.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { publishableKey } from "../_shared/supabase-keys.ts";

const env = (name: string) => Deno.env.get(name) || undefined;
const log = {
  error: (msg: string) => console.error(`[ler-pressao] ${msg}`),
  info: (msg: string) => console.log(`[ler-pressao] ${msg}`),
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
  const request = parseBpPhotoRequest(body);
  if (!request) return reply(400, { error: "Foto inválida ou grande demais. Tire outra foto." });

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
    return reply(500, { error: "Não foi possível ler a foto agora. Tente de novo." });
  }
  if (!quotaOk) return reply(429, { error: "Limite diário de uso da IA atingido. Digite os números." });

  // Qual IA tenta primeiro (Ajustes → IA). Consulta separada: sem a coluna, segue com o Gemini.
  const { data: aiPref } = await supabase.from("profiles").select("ai_first").eq("id", userData.user.id).maybeSingle();
  const aiCfg = { ...aiConfigFromEnv(env), first: aiFirstOf(aiPref?.ai_first) };

  try {
    const result = await readBpPhoto(request, aiCfg, log);
    // Log sem os números (dado de saúde): só se leu e qual IA.
    log.info(`ok leu=${result.reading ? "sim" : "nao"} foto=${request.image.length} ia=${result.provider}`);
    return reply(200, { reading: result.reading, provider: result.provider });
  } catch (err) {
    if (err instanceof AllProvidersFailed) {
      if (err.notConfigured) return reply(503, { error: "IA não configurada." });
      if (err.rateLimited) return reply(503, { error: "A IA está ocupada agora. Tente de novo em instantes ou digite os números." });
      return reply(502, { error: "A IA não conseguiu ler a foto. Tente de novo ou digite os números.", detail: err.summary });
    }
    return reply(502, { error: "A IA não conseguiu ler a foto. Tente de novo ou digite os números." });
  }
});
