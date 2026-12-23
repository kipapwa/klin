/**
 * "Preencher com a IA" no cadastro do exame: junta os arquivos (os novos, do
 * aparelho, e os já guardados, baixados do Storage) e o texto colado, reduz as fotos e manda à
 * função ler-exame em DOIS pedidos ao mesmo tempo: a "ficha" (tipo, nome,
 * data, local, resumo; resposta curta, volta em segundos) e o "texto" (o exame
 * transcrito em Markdown, a parte demorada). Gasta 2 da cota diária. Nada é
 * salvo aqui: a pessoa confere os campos e salva.
 *
 * Reserva para PDF: o Groq não lê PDF. Com PDF, o aparelho tira o texto (e
 * desenha as páginas escaneadas como fotos) com o pdf.js e manda junto em
 * `reserva`; a função só usa isso se o Gemini falhar.
 */
import { FunctionsHttpError } from "@supabase/supabase-js";
import { examMime, type ExamFile, type ExamReading } from "./exam";
import { downloadExamFile } from "./exams";
import { blobToBase64, shrinkImage } from "./image";
import { pdfBackup } from "./pdf-text";
import { UserFacingError } from "./records";
import { getSupabase } from "./supabase";

/** Lado maior das fotos enviadas: o texto miúdo do laudo continua legível. */
const MAX_SIDE = 2000;
/** Mesmo limite da função (~10 MB de arquivo em base64). */
const MAX_BASE64 = 14_000_000;
const MAX_FILES = 10;
/** Limites do Groq de visão (os mesmos da função): fotos da reserva entram nessa conta. */
const BACKUP_MAX_IMAGES = 5;
const BACKUP_MAX_BASE64 = 4_000_000;
/** Tirar o texto do PDF não pode segurar a leitura: passou disso, segue sem reserva. */
const BACKUP_TIMEOUT_MS = 8000;

interface Part {
  mime: string;
  data: string;
}
interface Backup {
  texto?: string;
  fotos?: Part[];
}

const offlineMsg = "Sem internet: a leitura pela IA precisa de conexão.";

/** Arquivo → { mime, data } aceito pela função; null = não deu para abrir (ex.: HEIC no Android). */
async function toPart(blob: Blob, mime: string): Promise<Part | null> {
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

  const files: Part[] = [];
  const pdfs: Blob[] = [];
  let skipped = 0;
  for (const get of sources) {
    const { blob, mime } = await get();
    const part = await toPart(blob, mime);
    if (part) files.push(part);
    else skipped++;
    if (part?.mime === "application/pdf") pdfs.push(blob);
  }
  if (!files.length && !pasted) throw new UserFacingError("Não consegui abrir as fotos neste aparelho. Tente tirar a foto pelo app.");
  if (files.reduce((n, f) => n + f.data.length, 0) > MAX_BASE64) {
    throw new UserFacingError("Os arquivos são grandes demais para a IA (até ~10 MB). Tente com menos páginas.");
  }

  const texto_ = pasted || undefined;
  const reserva = pdfs.length ? await buildBackup(pdfs, files, MAX_PASTED_TEXT - pasted.length) : undefined;
  const ficha = callReader(files, texto_, "ficha", reserva).then((reading) => {
    if (!reading) {
      throw new UserFacingError(
        files.length
          ? "A IA não conseguiu ler esse documento. Confira se é o resultado do exame, com as páginas inteiras e nítidas."
          : "A IA não conseguiu ler esse texto. Confira se é o resultado do exame.",
      );
    }
    return reading;
  });
  const texto = callReader(files, texto_, "texto", reserva).then((reading) => reading?.markdown ?? null);
  // Quem só olha a ficha não deixa o erro do texto "solto" (e vice-versa).
  ficha.catch(() => {});
  texto.catch(() => {});
  return { skipped, ficha, texto };
}

/**
 * Reserva dos PDFs: texto de todos (até `maxText` letras) + páginas escaneadas
 * como fotos, dentro dos limites do Groq (contando as fotos já enviadas).
 * Qualquer falha (PDF com senha, aparelho lento) = sem reserva, sem erro.
 */
async function buildBackup(pdfs: Blob[], files: Part[], maxText: number): Promise<Backup | undefined> {
  const photos = files.filter((f) => f.mime !== "application/pdf");
  let room = BACKUP_MAX_IMAGES - photos.length;
  let bytes = photos.reduce((n, f) => n + f.data.length, 0);
  const work = (async () => {
    const texts: string[] = [];
    const fotos: Part[] = [];
    let left = maxText;
    for (const pdf of pdfs) {
      if (left <= 0 && room <= 0) break;
      try {
        const out = await pdfBackup(pdf, { maxText: Math.max(0, left), maxImages: Math.max(0, room) });
        if (out.text) {
          texts.push(out.text);
          left -= out.text.length + 2;
        }
        for (const img of out.images) {
          const data = await blobToBase64(img);
          if (room <= 0 || bytes + data.length > BACKUP_MAX_BASE64) break;
          fotos.push({ mime: "image/jpeg", data });
          room--;
          bytes += data.length;
        }
      } catch {
        // PDF que o pdf.js não abre: esse fica sem reserva.
      }
    }
    const texto = texts.join("\n\n").slice(0, Math.max(0, maxText));
    return texto || fotos.length ? { ...(texto ? { texto } : {}), ...(fotos.length ? { fotos } : {}) } : undefined;
  })();
  const timeout = new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), BACKUP_TIMEOUT_MS));
  return Promise.race([work.catch(() => undefined), timeout]);
}

async function callReader(files: Part[], texto: string | undefined, parte: "ficha" | "texto", reserva?: Backup): Promise<ExamReading | null> {
  const { data, error } = await getSupabase().functions.invoke<{ reading: ExamReading | null }>("ler-exame", { body: { files, texto, parte, reserva } });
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
