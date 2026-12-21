/**
 * "Preencher com a IA" no cadastro do exame: junta os arquivos (os novos, do
 * aparelho, e os já guardados, baixados do Storage), reduz as fotos e manda à
 * função ler-exame. Gasta 1 da cota diária. Nada é salvo aqui: a pessoa
 * confere os campos e salva.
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

/** `skipped` = fotos que não abriram neste aparelho e ficaram de fora da leitura. */
export async function readExamWithAi({ keep, add }: { keep: ExamFile[]; add: File[] }): Promise<{ reading: ExamReading; skipped: number }> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw new UserFacingError(offlineMsg);
  const sources: Array<() => Promise<{ blob: Blob; mime: string }>> = [
    ...keep.map((f) => async () => ({ blob: await downloadExamFile(f.path), mime: f.mime })),
    ...add.map((f) => async () => ({ blob: f as Blob, mime: examMime(f) ?? "" })),
  ];
  if (!sources.length) throw new UserFacingError("Anexe o PDF ou tire uma foto do resultado primeiro.");
  if (sources.length > MAX_FILES) throw new UserFacingError(`A IA lê até ${MAX_FILES} arquivos por vez. Tire alguns e tente de novo.`);

  const files: Array<{ mime: string; data: string }> = [];
  let skipped = 0;
  for (const get of sources) {
    const { blob, mime } = await get();
    const part = await toPart(blob, mime);
    if (part) files.push(part);
    else skipped++;
  }
  if (!files.length) throw new UserFacingError("Não consegui abrir as fotos neste aparelho. Tente tirar a foto pelo app.");
  if (files.reduce((n, f) => n + f.data.length, 0) > MAX_BASE64) {
    throw new UserFacingError("Os arquivos são grandes demais para a IA (até ~10 MB). Tente com menos páginas.");
  }

  const { data, error } = await getSupabase().functions.invoke<{ reading: ExamReading | null }>("ler-exame", { body: { files } });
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
  if (!data?.reading) {
    throw new UserFacingError("A IA não conseguiu ler esse documento. Confira se é o resultado do exame, com as páginas inteiras e nítidas.");
  }
  return { reading: data.reading, skipped };
}
