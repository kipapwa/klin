/**
 * Ajustes → IA: testar cada IA sozinha e escolher qual tenta primeiro.
 * O teste vai à função `analisar` com { ia }, que usa um relato de exemplo
 * fixo (nenhum dado da pessoa sai do aparelho) e gasta 1 da cota diária.
 */
import { FunctionsHttpError } from "@supabase/supabase-js";
import { UserFacingError } from "./records";
import { getSupabase } from "./supabase";
import type { AiName, AiTestResult } from "./ai-choice";

export * from "./ai-choice";

const offline = () => typeof navigator !== "undefined" && navigator.onLine === false;

/** Testa uma IA. Erro de login, cota ou função fora do ar → UserFacingError. */
export async function testAi(ia: AiName): Promise<AiTestResult> {
  if (offline()) throw new UserFacingError("Sem internet: o teste precisa de conexão.");
  const { data, error } = await getSupabase().functions.invoke<AiTestResult>("analisar", { body: { ia } });
  if (error) {
    let message = offline() ? "Sem internet: o teste precisa de conexão." : "A função da IA não respondeu. Tente de novo.";
    if (error instanceof FunctionsHttpError) {
      try {
        const b = (await error.context.json()) as { error?: unknown };
        if (typeof b.error === "string") message = b.error;
      } catch {
        // resposta sem JSON
      }
    }
    throw new UserFacingError(message);
  }
  if (!data || typeof data.ok !== "boolean") {
    throw new UserFacingError("A função ainda não tem o teste. Publique as Edge Functions de novo.");
  }
  return data;
}

async function userId(): Promise<string> {
  const id = (await getSupabase().auth.getSession()).data.session?.user.id;
  if (!id) throw new UserFacingError("Sessão expirada. Entre novamente.");
  return id;
}

const MISSING_SQL = "Falta rodar o supabase/schema.sql no Supabase (coluna ai_first).";

/** Qual IA tenta primeiro (profiles.ai_first). */
export async function getAiFirst(): Promise<AiName> {
  const { data, error } = await getSupabase().from("profiles").select("ai_first").eq("id", await userId()).maybeSingle();
  if (error) throw new UserFacingError(error.code === "42703" ? MISSING_SQL : `Não foi possível carregar a ordem das IAs (código ${error.code || "rede"}).`);
  return (data as { ai_first?: string } | null)?.ai_first === "groq" ? "groq" : "gemini";
}

export async function setAiFirst(first: AiName): Promise<void> {
  const { error } = await getSupabase().from("profiles").update({ ai_first: first }).eq("id", await userId());
  if (error) throw new UserFacingError(error.code === "42703" || error.code === "PGRST204" ? MISSING_SQL : "Não foi possível salvar a ordem.");
}
