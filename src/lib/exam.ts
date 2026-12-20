/**
 * Exames guardados (aba Exames): tipos, validação do formulário, arquivos
 * aceitos, grupos por ano e busca na lista. Puro (testável no Node).
 * Dados em `exams` + bucket privado "exames" (lib/exams.ts).
 */

export type ExamKind = "lab" | "imaging" | "heart" | "other";

export interface ExamFile {
  path: string;
  name: string;
  mime: string;
  size: number;
}

export interface Exam {
  id: string;
  kind: ExamKind;
  title: string;
  exam_date: string; // AAAA-MM-DD
  place: string | null;
  notes: string | null;
  files: ExamFile[];
  created_at: string;
}

export const EXAM_KIND_ORDER: ExamKind[] = ["lab", "imaging", "heart", "other"];
export const EXAM_KIND_LABEL: Record<ExamKind, string> = {
  lab: "Laboratório",
  imaging: "Imagem",
  heart: "Coração",
  other: "Outro",
};
/** Exemplos que ajudam a escolher o tipo. */
export const EXAM_KIND_HINT: Record<ExamKind, string> = {
  lab: "sangue, urina, fezes",
  imaging: "raio-X, ultrassom, tomografia, ressonância",
  heart: "eletro, ecocardiograma, holter, MAPA",
  other: "laudos, biópsia, outros",
};
/** Emojis antigos o bastante para qualquer celular. */
export const EXAM_KIND_ICON: Record<ExamKind, string> = {
  lab: "🧪",
  imaging: "📷",
  heart: "❤️",
  other: "📄",
};

export const EXAM_LIMITS = { title: 120, place: 200, notes: 2000, files: 20, fileBytes: 20 * 1024 * 1024 } as const;
export const EXAM_MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] as const;
/** Para o seletor de arquivos (inclui extensões: alguns celulares mandam HEIC sem tipo). */
export const EXAM_ACCEPT = "application/pdf,image/*,.pdf,.heic,.heif";

const EXT_MIME: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif" };
export const MIME_EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif" };

/** Tipo do arquivo pelo `type` do navegador ou, se vier vazio, pela extensão do nome. null = não aceito. */
export function examMime(file: { name: string; type: string }): string | null {
  const type = file.type.toLowerCase();
  if ((EXAM_MIMES as readonly string[]).includes(type)) return type;
  if (type === "image/jpg") return "image/jpeg";
  if (type && type !== "application/octet-stream") return null;
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  return EXT_MIME[ext] ?? null;
}

/** Nome mostrado (e guardado): sem pastas, sem caracteres de controle, até 200. */
export function cleanFileName(name: string, fallback = "arquivo"): string {
  const base = name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (base || fallback).slice(-200);
}

export const isImage = (mime: string) => mime.startsWith("image/");

/** "850 KB" · "2,4 MB". */
export function sizeLabel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(".", ",")} MB`;
}

export interface ExamFormValues {
  kind: ExamKind;
  title: string;
  date: string;
  place: string;
  notes: string;
}

export interface ExamInput {
  kind: ExamKind;
  title: string;
  exam_date: string;
  place: string | null;
  notes: string | null;
}

export type ExamErrors = Partial<Record<"title" | "date" | "files", string>>;

/** Campos → exame. `fileCount` = arquivos que vão ficar (mantidos + novos). */
export function validateExam(v: ExamFormValues, fileCount: number, today: string): { value: ExamInput } | { errors: ExamErrors } {
  const errors: ExamErrors = {};
  const title = v.title.trim().slice(0, EXAM_LIMITS.title);
  if (!title) errors.title = "Escreva o nome do exame (ex.: Hemograma, Ultrassom do abdome).";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date) || Number.isNaN(Date.parse(`${v.date}T00:00:00Z`)) || v.date < "1900-01-01") {
    errors.date = "Escolha a data do exame.";
  } else if (v.date > today) {
    errors.date = "A data do exame não pode ser no futuro. Exame marcado vai na Agenda.";
  }
  if (fileCount < 1) errors.files = "Anexe o PDF ou tire uma foto do resultado.";
  else if (fileCount > EXAM_LIMITS.files) errors.files = `No máximo ${EXAM_LIMITS.files} arquivos por exame.`;
  if (Object.keys(errors).length) return { errors };
  return {
    value: {
      kind: EXAM_KIND_ORDER.includes(v.kind) ? v.kind : "other",
      title,
      exam_date: v.date,
      place: v.place.trim().slice(0, EXAM_LIMITS.place) || null,
      notes: v.notes.trim().slice(0, EXAM_LIMITS.notes) || null,
    },
  };
}

/** Mais recente primeiro (data do exame; empate pela ordem de inclusão). */
export function sortExams<T extends Pick<Exam, "exam_date" | "created_at">>(list: T[]): T[] {
  return [...list].sort((a, b) => b.exam_date.localeCompare(a.exam_date) || b.created_at.localeCompare(a.created_at));
}

/** Grupos por ano, do mais recente. */
export function groupByYear<T extends Pick<Exam, "exam_date" | "created_at">>(list: T[]): Array<{ year: string; items: T[] }> {
  const groups: Array<{ year: string; items: T[] }> = [];
  for (const e of sortExams(list)) {
    const year = e.exam_date.slice(0, 4);
    const last = groups.at(-1);
    if (last?.year === year) last.items.push(e);
    else groups.push({ year, items: [e] });
  }
  return groups;
}

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Busca no aparelho: nome, local, anotações e nome dos arquivos, sem acento; e filtro por tipo. */
export function filterExams<T extends Pick<Exam, "kind" | "title" | "place" | "notes" | "files">>(list: T[], query: string, kind: ExamKind | null): T[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return list.filter((e) => {
    if (kind && e.kind !== kind) return false;
    if (!words.length) return true;
    const text = fold([e.title, e.place ?? "", e.notes ?? "", ...e.files.map((f) => f.name)].join(" "));
    return words.every((w) => text.includes(w));
  });
}

/** "10/12/2026". */
export function examDateLabel(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
}
