/**
 * Leitura da pressão pela foto do visor do aparelho (função ler-pressao).
 *
 * Gemini (visão, JSON no esquema) primeiro; o Groq (modelo de visão, modo
 * JSON) é a reserva em qualquer falha. "Não deu para ler" é uma resposta
 * válida, não uma falha: não passa para a reserva, para a outra IA não
 * "adivinhar" números de uma foto ruim.
 *
 * PRIVACIDADE: a foto não é guardada nem vai para os logs; a função só
 * devolve os números, e a pessoa confere antes de salvar.
 *
 * TS puro, sem APIs do Deno (testável no Node).
 */
import { type AiConfig, AiError, geminiTimeout, type Logger, postJson, type Provider, runChain, supportsThinkingLevel } from "./ai.ts";
import { parseJsonObject } from "./clinical-note.ts";

export const PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
export type PhotoMime = (typeof PHOTO_MIMES)[number];
/** Base64 da foto (o app manda reduzida, ~200–600 KB). Groq aceita até 4 MB em base64. */
export const MAX_PHOTO_BASE64 = 4_000_000;

/** Mesmas faixas da tabela bp_readings. */
export const BP_RANGE = { systolic: [50, 300], diastolic: [30, 200], pulse: [20, 250] } as const;

export interface BpPhotoRequest {
  image: string;
  mime: PhotoMime;
}

export interface BpFromPhoto {
  systolic: number;
  diastolic: number;
  pulse: number | null;
}

export interface BpPhotoResult {
  /** null = não deu para ler com segurança. */
  reading: BpFromPhoto | null;
  provider: Provider;
}

export function parseBpPhotoRequest(body: unknown): BpPhotoRequest | null {
  if (!body || typeof body !== "object") return null;
  const { image, mime } = body as Record<string, unknown>;
  if (typeof mime !== "string" || !(PHOTO_MIMES as readonly string[]).includes(mime)) return null;
  if (typeof image !== "string" || image.length < 100 || image.length > MAX_PHOTO_BASE64) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(image)) return null;
  return { image, mime: mime as PhotoMime };
}

export const BP_PHOTO_PROMPT = `Você lê o visor de um aparelho digital de medir pressão arterial (monitor de pressão de braço ou de pulso) numa foto.
Devolva só os números da medição mostrada no visor:
- systolic: pressão máxima, sistólica (rótulo SYS, "máx." ou o número de cima), em mmHg;
- diastolic: pressão mínima, diastólica (rótulo DIA, "mín." ou o número do meio), em mmHg;
- pulse: batimentos por minuto (rótulo PUL, PULSE, um coração ou o número de baixo); null se não aparecer.
Regras:
- Ignore data, hora, número da memória (M), unidade, bateria e qualquer texto da caixa ou do manual.
- Não invente nem complete dígitos. Se o visor estiver apagado, cortado, borrado, com reflexo que esconda um dígito, se não for um aparelho de pressão ou se houver dúvida, devolva readable=false e os números como null.
- A máxima é sempre maior que a mínima.
Responda só com o JSON: {"readable": true|false, "systolic": número|null, "diastolic": número|null, "pulse": número|null}.`;

export const BP_PHOTO_JSON_SCHEMA = {
  type: "object",
  properties: {
    readable: { type: "boolean" },
    systolic: { type: ["integer", "null"] },
    diastolic: { type: ["integer", "null"] },
    pulse: { type: ["integer", "null"] },
  },
  required: ["readable", "systolic", "diastolic", "pulse"],
} as const;

const inRange = (v: unknown, [min, max]: readonly [number, number]): number | null => {
  const n = typeof v === "string" ? Number(v.trim()) : v;
  return typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

/**
 * Resposta da IA → leitura conferida, ou null se não deu para ler ou os
 * números não fazem sentido (fora da faixa, máxima ≤ mínima). Lança se a
 * resposta nem é o objeto esperado (aí vale tentar a reserva).
 */
export function validateBpPhoto(raw: unknown): BpFromPhoto | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("resposta sem objeto");
  const o = raw as Record<string, unknown>;
  if (o.readable === false) return null;
  const systolic = inRange(o.systolic, BP_RANGE.systolic);
  const diastolic = inRange(o.diastolic, BP_RANGE.diastolic);
  if (systolic === null || diastolic === null || systolic <= diastolic) return null;
  return { systolic, diastolic, pulse: inRange(o.pulse, BP_RANGE.pulse) };
}

// ---------------------------------------------------------------------
// IAs
// ---------------------------------------------------------------------

export async function readBpWithGemini(req: BpPhotoRequest, cfg: AiConfig): Promise<BpPhotoResult> {
  if (!cfg.geminiApiKey) throw new AiError("gemini", "sem chave");
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.geminiModel)}:generateContent`;
  const data = await postJson("gemini", url, {
    method: "POST",
    headers: { "x-goog-api-key": cfg.geminiApiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ inlineData: { mimeType: req.mime, data: req.image } }, { text: BP_PHOTO_PROMPT }] }],
      generationConfig: {
        temperature: 0,
        responseMimeType: "application/json",
        responseJsonSchema: BP_PHOTO_JSON_SCHEMA,
        maxOutputTokens: 1024,
        ...(supportsThinkingLevel(cfg.geminiModel) ? { thinkingConfig: { thinkingLevel: "LOW" } } : {}),
      },
    }),
  }, geminiTimeout(cfg));
  const candidate = (data.candidates as Array<Record<string, unknown>> | undefined)?.[0];
  if (!candidate) throw new AiError("gemini", "sem resposta (bloqueada ou vazia)");
  const parts = ((candidate.content as Record<string, unknown> | undefined)?.parts ?? []) as Array<{ text?: string; thought?: boolean }>;
  const text = parts.filter((p) => !p.thought && typeof p.text === "string").map((p) => p.text).join("");
  try {
    return { reading: validateBpPhoto(parseJsonObject(text)), provider: "gemini" };
  } catch {
    throw new AiError("gemini", "JSON inválido");
  }
}

export async function readBpWithGroq(req: BpPhotoRequest, cfg: AiConfig): Promise<BpPhotoResult> {
  if (!cfg.groqApiKey) throw new AiError("groq", "sem chave");
  const chat = await postJson("groq", "https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: "Bearer " + cfg.groqApiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: cfg.groqVisionModel ?? "qwen/qwen3.8-27b",
      temperature: 0,
      max_completion_tokens: 2048,
      // Qwen raciocina antes de responder; no modo JSON o Groq exige o raciocínio escondido.
      ...((cfg.groqVisionModel ?? "qwen/").startsWith("qwen/") ? { reasoning_format: "hidden" } : {}),
      response_format: { type: "json_object" },
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: BP_PHOTO_PROMPT },
            { type: "image_url", image_url: { url: `data:${req.mime};base64,${req.image}` } },
          ],
        },
      ],
    }),
  }, cfg.timeoutMs);
  const choices = chat.choices as Array<{ message?: { content?: string } }> | undefined;
  try {
    return { reading: validateBpPhoto(parseJsonObject(choices?.[0]?.message?.content ?? "")), provider: "groq" };
  } catch {
    throw new AiError("groq", "JSON inválido");
  }
}

type PhotoStep = (req: BpPhotoRequest, cfg: AiConfig) => Promise<BpPhotoResult>;

/** Foto do visor → números: Gemini primeiro, Groq de reserva. */
export function readBpPhoto(req: BpPhotoRequest, cfg: AiConfig, log: Logger, steps: Partial<Record<Provider, PhotoStep>> = {}): Promise<BpPhotoResult> {
  return runChain(cfg, log, {
    gemini: () => (steps.gemini ?? readBpWithGemini)(req, cfg),
    groq: () => (steps.groq ?? readBpWithGroq)(req, cfg),
  });
}
