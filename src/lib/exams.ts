/**
 * Exames guardados: tabela `exams` + arquivos no bucket privado "exames"
 * (só o dono lê/grava/apaga, pelas políticas do Storage). Regras em ./exam.
 */
import { cleanFileName, EXAM_LIMITS, examMime, isImage, MIME_EXT, sortExams, type Exam, type ExamFile, type ExamInput } from "./exam";
import type { ExamForAi } from "./exam-report";
import { shrinkImage } from "./image";
import { getSupabase } from "./supabase";
import { isNetworkFailure, UserFacingError } from "./records";

const BUCKET = "exames";
/** Lista: sem content_md (o texto do exame é grande e iria inteiro para o guardado da tela). */
const COLUMNS = "id, kind, title, exam_date, place, notes, ai_summary, files, created_at";
const DETAIL_COLUMNS = `${COLUMNS}, content_md`;
/** Fotos maiores que isso são reduzidas (lado maior 2400 px): o texto do laudo continua legível. */
const SHRINK_ABOVE = 1.5 * 1024 * 1024;

const offline = () => new UserFacingError("Sem internet. Tente de novo quando a conexão voltar.");
const fail = (what: string, error: { code?: string } | null) =>
  isNetworkFailure(error) ? offline() : new UserFacingError(`Não foi possível ${what}${error?.code ? ` (código ${error.code})` : ""}.`);

export async function listExams(): Promise<Exam[]> {
  const { data, error } = await getSupabase().from("exams").select(COLUMNS).order("exam_date", { ascending: false }).limit(1000);
  if (error) throw fail("carregar os exames", error);
  return sortExams((data ?? []) as Exam[]);
}

export async function getExam(id: string): Promise<Exam | null> {
  const { data, error } = await getSupabase().from("exams").select(DETAIL_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw fail("carregar o exame", error);
  return (data as Exam | null) ?? null;
}

/** Arquivo escolhido → o que vai para o Storage (foto grande reduzida; HEIC que não abre vai como está). */
async function prepare(file: File): Promise<{ blob: Blob; mime: string; name: string }> {
  const mime = examMime(file);
  const name = cleanFileName(file.name, "arquivo");
  if (!mime) throw new UserFacingError(`"${name}" não é PDF nem foto. Escolha um PDF ou uma imagem.`);
  if (isImage(mime) && file.size > SHRINK_ABOVE) {
    try {
      const jpeg = await shrinkImage(file, 2400, 0.88);
      if (jpeg.size < file.size) return { blob: jpeg, mime: "image/jpeg", name: name.replace(/\.[^.]*$/, "") + ".jpg" };
    } catch {
      // o navegador não abre (ex.: HEIC no Android): envia o original
    }
  }
  if (file.size > EXAM_LIMITS.fileBytes) throw new UserFacingError(`"${name}" passa de 20 MB. Envie um arquivo menor.`);
  if (file.size === 0) throw new UserFacingError(`"${name}" está vazio.`);
  return { blob: file, mime, name };
}

export interface SaveExamArgs {
  id?: string;
  input: ExamInput;
  /** Arquivos já guardados que continuam. */
  keep: ExamFile[];
  /** Arquivos guardados antes da edição (os que saíram de `keep` são apagados depois de salvar). */
  previous?: ExamFile[];
  add: File[];
  onProgress?: (sent: number, total: number) => void;
}

export async function saveExam({ id, input, keep, previous = [], add, onProgress }: SaveExamArgs): Promise<Exam> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) throw offline();
  const supabase = getSupabase();
  const userId = (await supabase.auth.getSession()).data.session?.user.id;
  if (!userId) throw new UserFacingError("Sessão expirada. Entre novamente.");
  const examId = id ?? crypto.randomUUID();

  const prepared = [];
  for (const f of add) prepared.push(await prepare(f));

  const uploaded: ExamFile[] = [];
  const removeUploaded = () => (uploaded.length ? supabase.storage.from(BUCKET).remove(uploaded.map((f) => f.path)) : null);
  try {
    for (const [i, p] of prepared.entries()) {
      onProgress?.(i, prepared.length);
      const path = `${userId}/${examId}/${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}.${MIME_EXT[p.mime] ?? "bin"}`;
      const { error } = await supabase.storage.from(BUCKET).upload(path, p.blob, { contentType: p.mime, upsert: false });
      if (error) {
        if (isNetworkFailure(error)) throw offline();
        throw new UserFacingError(`Não foi possível enviar "${p.name}". Tente de novo.`);
      }
      uploaded.push({ path, name: p.name, mime: p.mime, size: p.blob.size });
    }
    onProgress?.(prepared.length, prepared.length);

    const row = { ...input, files: [...keep, ...uploaded] };
    const q = id ? supabase.from("exams").update(row).eq("id", id) : supabase.from("exams").insert({ id: examId, ...row });
    const { data, error } = await q.select(DETAIL_COLUMNS).single();
    if (error || !data) throw fail("salvar o exame", error);

    const kept = new Set(keep.map((f) => f.path));
    const gone = previous.filter((f) => !kept.has(f.path)).map((f) => f.path);
    if (gone.length) await supabase.storage.from(BUCKET).remove(gone); // sobra no Storage não é grave
    return data as Exam;
  } catch (err) {
    await removeUploaded();
    throw err instanceof UserFacingError ? err : new UserFacingError("Não foi possível salvar o exame.");
  }
}

/** Apaga o exame e os arquivos dele. */
export async function deleteExam(exam: Pick<Exam, "id" | "files">): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from("exams").delete().eq("id", exam.id);
  if (error) throw fail("apagar o exame", error);
  if (exam.files.length) await supabase.storage.from(BUCKET).remove(exam.files.map((f) => f.path));
}

/** Conteúdo do arquivo (mostrar a foto na tela ou baixar). */
export async function downloadExamFile(path: string): Promise<Blob> {
  const { data, error } = await getSupabase().storage.from(BUCKET).download(path);
  if (error || !data) throw isNetworkFailure(error) ? offline() : new UserFacingError("Não foi possível abrir o arquivo.");
  return data;
}

/** Endereço temporário (5 min) para abrir o PDF no leitor do celular. */
export async function signedExamUrl(path: string): Promise<string> {
  const { data, error } = await getSupabase().storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data) throw isNetworkFailure(error) ? offline() : new UserFacingError("Não foi possível abrir o arquivo.");
  return data.signedUrl;
}

/** Item da lista guardada: o exame sem o texto inteiro. */
export function listItem(e: Exam): Exam {
  const { content_md: _omit, ...rest } = e;
  void _omit;
  return rest;
}

/** No máximo isso de exames vai para a IA (o texto passa do limite bem antes). */
const AI_MAX_EXAMS = 100;

/**
 * Exames com o texto transcrito, para o "Perguntar à IA". `ids` = só esses
 * (lista filtrada ou um exame); null = os mais recentes.
 */
export async function getExamsForAi(ids: string[] | null): Promise<ExamForAi[]> {
  let q = getSupabase().from("exams").select("kind, title, exam_date, place, notes, ai_summary, content_md");
  if (ids) {
    if (!ids.length) return [];
    q = q.in("id", ids.slice(0, AI_MAX_EXAMS));
  }
  const { data, error } = await q.order("exam_date", { ascending: false }).limit(AI_MAX_EXAMS);
  if (error) throw fail("carregar os exames", error);
  return (data ?? []) as ExamForAi[];
}
