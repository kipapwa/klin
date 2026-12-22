/**
 * Resumo para levar à consulta (Agenda → compromisso → "Resumo para a
 * consulta"): conteúdo puro e testável. O desenho em PDF e a prévia são os
 * mesmos dos outros relatórios (ReportDoc → report-pdf.ts / ReportPaper).
 *
 * Junta o que aconteceu no período (padrão: desde a última consulta ou
 * retorno que já passou; sem ela, 90 dias): perguntas anotadas, remédios em
 * uso com a adesão, registros, pressão e exames com os valores fora da
 * referência. Tudo é montado no aparelho.
 */
import { KIND_LABEL, type Appointment } from "./appointment.ts";
import { bpText, classify, summarize, type BpReading } from "./blood-pressure.ts";
import { adherence } from "./doses.ts";
import { OUT_OF_RANGE_HEADING, type Exam } from "./exam.ts";
import { CATEGORY_LABEL, scheduleText } from "./labels.ts";
import type { ReportBlock, ReportDoc, ReportSection } from "./report.ts";
import type { MedicalRecord, Medication, MedicationLog } from "./types.ts";

/** "ultima" = desde a última consulta/retorno; ou um número de dias. */
export type VisitPeriod = "ultima" | 30 | 90 | 180;
export const VISIT_PERIODS: VisitPeriod[] = ["ultima", 30, 90, 180];
const DAY = 86_400_000;
/** Sem consulta anterior: últimos 90 dias. Com ela, no máximo 1 ano. */
const DEFAULT_DAYS = 90;
const MAX_DAYS = 365;
const MAX_RECORDS = 40;
const SHORT = 220;

/** Última consulta ou retorno que já passou, antes deste compromisso. */
export function previousVisit(current: Pick<Appointment, "id" | "scheduled_at">, all: Appointment[], now: number): Appointment | null {
  const limit = Math.min(Date.parse(current.scheduled_at), now);
  return (
    all
      .filter((a) => a.id !== current.id && (a.kind === "consultation" || a.kind === "follow_up") && Date.parse(a.scheduled_at) < limit)
      .sort((a, b) => Date.parse(b.scheduled_at) - Date.parse(a.scheduled_at))[0] ?? null
  );
}

/** Início do período (ms) e de onde veio. */
export function periodStart(period: VisitPeriod, previous: Appointment | null, now: number): { from: number; since: Appointment | null } {
  if (period === "ultima" && previous) return { from: Math.max(Date.parse(previous.scheduled_at), now - MAX_DAYS * DAY), since: previous };
  return { from: now - (period === "ultima" ? DEFAULT_DAYS : period) * DAY, since: null };
}

function fmt(timeZone: string, withTime: boolean) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

const short = (t: string, max = SHORT) => (t.length > max ? `${t.slice(0, max - 3).trimEnd()}...` : t);
const ymdIn = (ms: number, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
const dmy = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

/** Só a parte "Fora da referência" do resumo do exame (o resto fica no app). */
export function outOfRange(summary: string | null): string | null {
  if (!summary) return null;
  const i = summary.indexOf(OUT_OF_RANGE_HEADING);
  if (i < 0) return null;
  const lines = summary
    .slice(i + OUT_OF_RANGE_HEADING.length)
    .split("\n")
    .map((l) => l.replace(/^\s*[•-]\s*/, "").trim())
    .filter(Boolean);
  return lines.length ? lines.join("\n") : null;
}

export function buildVisitSummary(input: {
  appointment: Appointment;
  since: Appointment | null;
  from: number;
  records: MedicalRecord[];
  medications: Medication[];
  logs: (MedicationLog & { medication_id: string })[];
  readings: BpReading[];
  exams: Exam[];
  email: string | null;
  generatedAt: Date;
  timeZone: string;
}): ReportDoc {
  const { appointment: a, from, timeZone } = input;
  const now = input.generatedAt.getTime();
  const days = Math.max(1, Math.round((now - from) / DAY));
  const d = fmt(timeZone, false);
  const dt = fmt(timeZone, true);
  const sections: ReportSection[] = [];

  // 1. O que levar: anotações e perguntas.
  const ask: ReportBlock[] = [];
  if (a.notes?.trim()) ask.push({ label: "Anotações", text: a.notes.trim() });
  if (a.questions?.trim()) ask.push({ label: "Perguntas", text: a.questions.trim() });
  sections.push({
    heading: "Perguntas para o médico",
    blocks: ask.length ? ask : [{ text: "Nenhuma pergunta anotada. Dica: na Agenda, \"Montar com a IA\" sugere perguntas a partir dos seus registros." }],
  });

  // 2. Remédios em uso, com a adesão no período.
  const inUse = input.medications.filter((m) => m.is_active && m.next_dose_at !== null).sort((x, y) => x.name.localeCompare(y.name, "pt-BR"));
  const ended = input.medications.filter((m) => !(m.is_active && m.next_dose_at !== null) && m.ends_at && Date.parse(m.ends_at) >= from && Date.parse(m.starts_at) <= now);
  const medBlocks: ReportBlock[] = inUse.map((m) => {
    const ad = adherence(m, input.logs.filter((l) => l.medication_id === m.id), now, days);
    const parts = [scheduleText(m), m.duration_days ? `por ${m.duration_days} dias` : "uso contínuo", `desde ${d.format(new Date(m.starts_at))}`];
    if (m.instructions) parts.push(m.instructions);
    if (ad.percent !== null) parts.push(`tomou ${ad.taken} de ${ad.expected} ${ad.expected === 1 ? "dose" : "doses"} no período (${ad.percent}%)`);
    return { label: `${m.name}${m.dosage ? ` (${m.dosage})` : ""}`, text: parts.join("; ") };
  });
  if (ended.length) {
    medBlocks.push({ label: "Encerrados no período", text: ended.map((m) => `${m.name}${m.dosage ? ` (${m.dosage})` : ""} até ${d.format(new Date(m.ends_at!))}`).join("\n") });
  }
  sections.push({ heading: "Remédios", blocks: medBlocks.length ? medBlocks : [{ text: "Nenhum remédio em uso registrado no app." }] });

  // 3. Registros (sintomas, receitas, procedimentos…) do período.
  const records = input.records.filter((r) => Date.parse(r.recorded_at) >= from).sort((x, y) => Date.parse(y.recorded_at) - Date.parse(x.recorded_at));
  const critical = records.filter((r) => r.severity === "critical").length;
  const recBlocks: ReportBlock[] = records.slice(0, MAX_RECORDS).map((r) => {
    const parts: string[] = [];
    if (r.severity === "critical") parts.push("ALERTA");
    if (r.chief_complaint?.trim()) parts.push(short(r.chief_complaint.trim()));
    else if (r.observations?.trim()) parts.push(short(r.observations.trim()));
    if (r.plan?.trim()) parts.push(`Conduta: ${short(r.plan.trim(), 160)}`);
    return {
      label: `${dt.format(new Date(r.recorded_at))} · ${CATEGORY_LABEL[r.category]} · ${r.title || "Registro sem título"}`,
      text: parts.join(" - ") || "Sem detalhes.",
    };
  });
  if (records.length > MAX_RECORDS) recBlocks.push({ text: `... e mais ${records.length - MAX_RECORDS} registros mais antigos (veja no app).` });
  sections.push({
    heading: `Registros do período (${records.length})`,
    alert: critical > 0,
    blocks: recBlocks.length ? recBlocks : [{ text: "Nada registrado no período." }],
  });

  // 4. Pressão.
  const readings = input.readings.filter((r) => Date.parse(r.measured_at) >= from);
  const s = summarize(readings);
  sections.push({
    heading: "Pressão arterial",
    blocks: s
      ? [
          {
            text: [
              `${s.count} ${s.count === 1 ? "medição" : "medições"}. Média ${s.avgSystolic}/${s.avgDiastolic} mmHg (${classify(s.avgSystolic, s.avgDiastolic).label})${s.avgPulse ? `, batimentos ${s.avgPulse} bpm` : ""}.`,
              `Mais alta: ${bpText(s.max)} em ${dt.format(new Date(s.max.measured_at))}. Mais baixa: ${bpText(s.min)} em ${dt.format(new Date(s.min.measured_at))}.`,
              s.highCount ? `${s.highCount} ${s.highCount === 1 ? "medição" : "medições"} em 140/90 ou mais.` : "Nenhuma medição em 140/90 ou mais.",
            ].join("\n"),
          },
        ]
      : [{ text: "Nenhuma medição no período." }],
  });

  // 5. Exames feitos no período, com o que veio fora da referência.
  const fromDay = ymdIn(from, timeZone);
  const exams = input.exams.filter((e) => e.exam_date >= fromDay).sort((x, y) => y.exam_date.localeCompare(x.exam_date));
  sections.push({
    heading: `Exames do período (${exams.length})`,
    blocks: exams.length
      ? exams.map((e) => {
          const out = outOfRange(e.ai_summary);
          const text = out
            ? `Fora da referência:\n${out}`
            : e.ai_summary
              ? "Nenhum valor fora da referência apontado."
              : "Resultado guardado no app (não lido pela IA).";
          return { label: `${dmy(e.exam_date)} · ${e.title}${e.place ? ` · ${e.place}` : ""}`, text };
        })
      : [{ text: "Nenhum exame guardado no período." }],
  });

  const meta = [
    `${a.title.toLowerCase().startsWith(KIND_LABEL[a.kind].toLowerCase()) ? a.title : `${KIND_LABEL[a.kind]}: ${a.title}`} - ${dt.format(new Date(a.scheduled_at))}${a.location ? ` - ${a.location}` : ""}`,
    `Período: ${d.format(new Date(from))} a ${d.format(input.generatedAt)}${input.since ? ` (desde ${KIND_LABEL[input.since.kind].toLowerCase()} "${input.since.title}")` : ` (últimos ${days} dias)`}`,
    `Gerado em ${dt.format(input.generatedAt)}`,
    ...(input.email ? [`Conta: ${input.email}`] : []),
  ];
  if (critical) meta.push(`ATENÇÃO: ${critical} ${critical === 1 ? "registro com alerta" : "registros com alerta"} no período`);

  return {
    title: "Resumo para a consulta",
    meta,
    sections,
    footer: "Klin · Resumo feito pelo próprio paciente com o que registrou no app. Não substitui a avaliação do médico.",
  };
}

/** Nome do arquivo sem dado clínico. */
export function visitSummaryFilename(date: Date): string {
  return `klin-resumo-consulta-${date.toISOString().slice(0, 10)}.pdf`;
}
