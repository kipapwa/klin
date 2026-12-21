import type { AiConfig } from "./ai.ts";

/** Configuração das IAs a partir dos segredos da função (mesma para todas as funções). */
export function aiConfigFromEnv(env: (name: string) => string | undefined): AiConfig {
  const ms = (name: string, fallback: number) => {
    const v = Number(env(name));
    return Number.isFinite(v) && v >= 5000 ? v : fallback;
  };
  return {
    geminiApiKey: env("GEMINI_API_KEY"),
    geminiModel: env("GEMINI_MODEL") ?? "gemini-3.8-flash",
    groqApiKey: env("GROQ_API_KEY"),
    groqTranscriptionModel: env("GROQ_TRANSCRIPTION_MODEL") ?? "whisper-large-v3",
    // llama-3.3-70b-versatile passou a ser plano Enterprise no Groq; gpt-oss-120b é de produção.
    groqChatModel: env("GROQ_CHAT_MODEL") ?? "openai/gpt-oss-120b",
    groqVisionModel: env("GROQ_VISION_MODEL") ?? "qwen/qwen3.8-27b",
    // A função tem ~150 s no total: Gemini até 80 s + reserva no Groq (até 2 chamadas de 30 s).
    timeoutMs: ms("AI_TIMEOUT_MS", 30000),
    geminiTimeoutMs: ms("GEMINI_TIMEOUT_MS", 80000),
  };
}
