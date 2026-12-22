/**
 * "Preencher com a IA" no cadastro do exame: junta os arquivos (os novos, do
 * aparelho, e os já guardados, baixados do Storage) e o texto colado, reduz as fotos e manda à
 * função ler-exame em DOIS pedidos ao mesmo tempo: a "ficha" (tipo, nome,
 * data, local, resumo; resposta curta, volta em segundos) e o "texto" (o exame
 * transcrito em Markdown, a parte demorada). Gasta 2 da cota diária. Nada é
 * salvo aqui: a pessoa confere os campos e salva.
 */
import { FunctionsHttpError } from "@supabase/supabase-js";
import { examMime, type ExamFile, type ExamReading } from "./exam";
import { downloadExamFile } from "./exams";
import { blobToBase64, shrinkImage } from "./image";
import { UserFacingError } from "./records";
import { getSupabase } from "./supabase";

/** Lado maior das fotos enviadas: o texto miúdo do laudo continua legível. */
const MAX_SIDE = 2000;
/** Mesmo limite da função (~10 MB de arquivo em base64). */
const MAX_BASE64 = 14_000_000;
const MAX_FILES = 10;

const offlineMsg = "Sem internet: a leitura pela IA precisa de conexão.";

/** Arquivo → { mime, data } aceito pela função; null = não deu para abrir (ex.: HEIC no Android). */
async function toPart(blob: Blob, mime: string): Promise<{ mime: string; data: string } | null> {
  if (mime === "application/pdf") return { mime, data: await blobToBase64(blob) };
  try {
    return { mime: "image/jpeg", data: await blobToBase64(await shrinkImage(blob, MAX_SIDE, 0.85)) };
  } catch {
    return null;
  }
}

export interface ExamAiRun {
  /** Fotos que não abriram neste aparelho e ficaram de fora da leitura. */
  skipped: number;
  /** Tipo, nome, data, local e resumo (sem a transcrição). */
  ficha: Promise<ExamReading>;
  /** O exame transcrito em Markdown (null = a IA não transcreveu). */
  texto: Promise<string | null>;
}

/** Texto colado: até 60 mil letras (o mesmo limite da função). */
export const MAX_PASTED_TEXT = 60000;

export async function readExamWithAi({ keep, add, text = "" }: { keep: ExamFile[]; add: File[]; text?: string }): Promise<ExamAiRun> {
  const pasted = text.trim();
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new UserFacingError(offlineMsg);
  const sources: Array<() => Promise<{ blob: Blob; mime: string }>> = [
    ...keep.map((f) => async () => ({ blob: await downloadExamFile(f.path), mime: f.mime })),
    ...add.map((f) => async () => ({ blob: f as Blob, mime: examMime(f) ?? "" })),
  ];
  if (!sources.length && !pasted) throw new UserFacingError("Anexe o PDF, tire uma foto ou cole o texto do resultado primeiro.");
  if (pasted.length > MAX_PASTED_TEXT) throw new UserFacingError("O texto colado é grande demais para a IA (até 60 mil letras).");
  if (sources.length > MAX_FILES) throw new UserFacingError(`A IA lê até ${MAX_FILES} arquivos por vez. Tire alguns e tente de novo.`);

  const files: Array<{ mime: string; data: string }> = [];
  let skipped = 0;
  for (const get of sources) {
    const { blob, mime } = await get();
    const part = await toPart(blob, mime);
    if (part) files.push(part);
    else skipped++;
  }
  if (!files.length && !pasted) throw new UserFacingError("Não consegui abrir as fotos neste aparelho. Tente tirar a foto pelo app.");
  if (files.reduce((n, f) => n + f.data.length, 0) > MAX_BASE64) {
    throw new UserFacingError("Os arquivos são grandes demais para a IA (até ~10 MB). Tente com menos páginas.");
  }

  const texto_ = pasted || undefined;
  const ficha = callReader(files, texto_, "ficha").then((reading) => {
    if (!reading) {
      throw new UserFacingError(
        files.length
          ? "A IA não conseguiu ler esse documento. Confira se é o resultado do exame, com as páginas inteiras e nítidas."
          : "A IA não conseguiu ler esse texto. Confira se é o resultado do exame.",
      );
    }
    return reading;
  });
  const texto = callReader(files, texto_, "texto").then((reading) => reading?.markdown ?? null);
  // Quem só olha a ficha não deixa o erro do texto "solto" (e vice-versa).
  ficha.catch(() => {});
  texto.catch(() => {});
  return { skipped, ficha, texto };
}

async function callReader(files: Array<{ mime: string; data: string }>, texto: string | undefined, parte: "ficha" | "texto"): Promise<ExamReading | null> {
  const { data, error } = await getSupabase().functions.invoke<{ reading: ExamReading | null }>("ler-exame", { body: { files, texto, parte } });
  if (error) {
    let message = "A IA não conseguiu ler o exame. Tente de novo ou preencha à mão.";
    if (error instanceof FunctionsHttpError) {
      try {
        const b = (await error.context.json()) as { error?: unknown };
        if (typeof b.error === "string") message = b.error;
      } catch {
        // resposta sem JSON
      }
    } else if (typeof navigator !== "undefined" && navigator.onLine === false) {
      message = offlineMsg;
    }
    throw new UserFacingError(message);
  }
  return data?.reading ?? null;
}
