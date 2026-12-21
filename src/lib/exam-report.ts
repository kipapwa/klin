/**
 * Exames → relatório em texto para o "Perguntar à IA" da aba Exames.
 * Do mais recente para o mais antigo: se passar do limite, o corte
 * (reportToText) tira os mais antigos. Puro (testável no Node).
 */
import { EXAM_KIND_LABEL, examDateLabel, type Exam } from "./exam.ts";
import type { ReportDoc } from "./report.ts";

export type ExamForAi = Pick<Exam, "kind" | "title" | "exam_date" | "place" | "notes" | "ai_summary" | "content_md">;

/** Exames sem texto: a IA só sabe o nome e a data deles. */
export const countWithoutText = (list: ExamForAi[]) => list.filter((e) => !e.content_md && !e.ai_summary).length;

export function buildExamsReport(exams: ExamForAi[], now: Date): ReportDoc {
  const sorted = [...exams].sort((a, b) => b.exam_date.localeCompare(a.exam_date));
  return {
    title: "Exames guardados",
    meta: [`${sorted.length} ${sorted.length === 1 ? "exame" : "exames"}`, `Gerado em ${now.toLocaleDateString("pt-BR")}`],
    sections: sorted.map((e) => {
      const blocks: ReportDoc["sections"][number]["blocks"] = [{ label: "Tipo", text: EXAM_KIND_LABEL[e.kind] }];
      if (e.place) blocks.push({ label: "Local", text: e.place });
      if (e.notes) blocks.push({ label: "Anotações da pessoa", text: e.notes });
      if (e.ai_summary) blocks.push({ label: "Resumo", text: e.ai_summary });
      if (e.content_md) blocks.push({ label: "Texto do exame", text: `\n${e.content_md}` });
      if (!e.content_md && !e.ai_summary) blocks.push({ text: "(Só o arquivo guardado: o conteúdo deste exame não foi lido.)" });
      return { heading: `${examDateLabel(e.exam_date)} — ${e.title}`, blocks };
    }),
    footer: "Klin",
  };
}
