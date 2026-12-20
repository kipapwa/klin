/**
 * Agenda de consultas e exames: tipos, validação do formulário, ordem da
 * lista, textos de data e o pedido de perguntas para a IA. Puro (testável no Node).
 * Dados em `appointments` (lib/appointments.ts).
 */
import { fromLocalInputs } from "./record-edit.ts";

export type AppointmentKind = "consultation" | "exam" | "follow_up" | "procedure" | "other";

export interface Appointment {
  id: string;
  kind: AppointmentKind;
  title: string;
  scheduled_at: string;
  location: string | null;
  notes: string | null;
  questions: string | null;
  record_id: string | null;
  remind: boolean;
}

export const KIND_ORDER: AppointmentKind[] = ["consultation", "exam", "follow_up", "procedure", "other"];
export const KIND_LABEL: Record<AppointmentKind, string> = {
  consultation: "Consulta",
  exam: "Exame",
  follow_up: "Retorno",
  procedure: "Procedimento",
  other: "Outro",
};
/** Emojis antigos o bastante para qualquer celular. */
export const KIND_ICON: Record<AppointmentKind, string> = {
  consultation: "🩺",
  exam: "🧪",
  follow_up: "🔁",
  procedure: "💉",
  other: "📌",
};

export const LIMITS = { title: 120, location: 200, notes: 2000, questions: 4000 } as const;

export interface AppointmentFormValues {
  kind: AppointmentKind;
  title: string;
  date: string;
  time: string;
  location: string;
  notes: string;
  remind: boolean;
}

export interface AppointmentInput {
  kind: AppointmentKind;
  title: string;
  scheduled_at: string;
  location: string | null;
  notes: string | null;
  remind: boolean;
}

export type AppointmentErrors = Partial<Record<"title" | "when", string>>;

/** Campos → compromisso; datas passadas valem (anotar algo que já aconteceu). */
export function validateAppointment(v: AppointmentFormValues, now: number): { value: AppointmentInput } | { errors: AppointmentErrors } {
  const errors: AppointmentErrors = {};
  const title = v.title.trim().slice(0, LIMITS.title);
  if (!title) errors.title = "Escreva com quem é ou o que é (ex.: Cardiologista, Exame de sangue).";
  const when = fromLocalInputs(v.date, v.time, now);
  if ("error" in when) errors.when = when.error;
  if (Object.keys(errors).length || "error" in when) return { errors };
  return {
    value: {
      kind: KIND_ORDER.includes(v.kind) ? v.kind : "other",
      title,
      scheduled_at: when.iso,
      location: v.location.trim().slice(0, LIMITS.location) || null,
      notes: v.notes.trim().slice(0, LIMITS.notes) || null,
      remind: v.remind,
    },
  };
}

/** Compromisso que começou há menos de 3 h ainda aparece em "Próximos". */
const STILL_UPCOMING_MS = 3 * 60 * 60 * 1000;

export function splitAgenda<T extends Pick<Appointment, "scheduled_at">>(list: T[], now: number): { upcoming: T[]; past: T[] } {
  const at = (a: T) => Date.parse(a.scheduled_at);
  const upcoming = list.filter((a) => at(a) >= now - STILL_UPCOMING_MS).sort((a, b) => at(a) - at(b));
  const past = list.filter((a) => at(a) < now - STILL_UPCOMING_MS).sort((a, b) => at(b) - at(a));
  return { upcoming, past };
}

function dayKey(d: Date, timeZone?: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** "Hoje, 14:30" · "Amanhã, 08:00" · "seg., 25/11/2026, 08:00". */
export function whenLabel(iso: string, now: number, timeZone?: string): string {
  const d = new Date(iso);
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone, hour: "2-digit", minute: "2-digit" }).format(d);
  const key = dayKey(d, timeZone);
  if (key === dayKey(new Date(now), timeZone)) return `Hoje, ${time}`;
  if (key === dayKey(new Date(now + 86_400_000), timeZone)) return `Amanhã, ${time}`;
  if (key === dayKey(new Date(now - 86_400_000), timeZone)) return `Ontem, ${time}`;
  const date = new Intl.DateTimeFormat("pt-BR", { timeZone, weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
  return `${date}, ${time}`;
}

/** "em 3 dias", "em 2 h", "em 15 min", "agora", "há 2 dias". */
export function countdown(iso: string, now: number): string {
  const diff = Date.parse(iso) - now;
  const abs = Math.abs(diff);
  const min = Math.round(abs / 60_000);
  const text =
    min < 60 ? `${Math.max(min, 1)} min` : min < 24 * 60 ? `${Math.round(min / 60)} h` : Math.round(min / 1440) === 1 ? "1 dia" : `${Math.round(min / 1440)} dias`;
  if (abs < 5 * 60_000) return "agora";
  return diff > 0 ? `em ${text}` : `há ${text}`;
}

/** Pedido fixo para a IA montar as perguntas da consulta. */
export function questionsRequest(kind: AppointmentKind): string {
  const what = kind === "exam" ? "este exame" : kind === "procedure" ? "este procedimento" : "esta consulta";
  return `Monte uma lista curta (até 8 itens) de perguntas para eu levar a ${what}, com base nos meus dados. Uma pergunta por linha, começando com "- ". Se fizer sentido, inclua no fim o que levar ou preparar.`;
}

/** Conteúdo enviado à IA: o compromisso + os relatórios (já em texto), cada um cortado. */
export function questionsContext(a: Pick<Appointment, "kind" | "title" | "scheduled_at" | "location" | "notes">, reports: string[], max = 60_000): string {
  const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "full", timeStyle: "short" }).format(new Date(a.scheduled_at));
  const head = [
    "== Compromisso",
    `Tipo: ${KIND_LABEL[a.kind]}`,
    `Com/o quê: ${a.title}`,
    `Quando: ${date}`,
    ...(a.location ? [`Local: ${a.location}`] : []),
    ...(a.notes ? [`Anotações: ${a.notes}`] : []),
  ].join("\n");
  const room = Math.floor((max - head.length - 10) / Math.max(reports.length, 1));
  const parts = reports.filter(Boolean).map((r) => (r.length <= room ? r : `${r.slice(0, room - 40)}\n[... cortado por tamanho]`));
  return [head, ...parts].join("\n\n").slice(0, max);
}

// ---------------------------------------------------------------------
// Calendário do mês (aba Agenda). Dias como "AAAA-MM-DD" no fuso do aparelho
// (ou no `timeZone` dado, nos testes). A grade é feita em UTC só para contar
// dias, sem depender do horário de verão.
// ---------------------------------------------------------------------

export const isDayKey = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** Dia ("AAAA-MM-DD") em que o instante cai. */
export function dayOf(at: string | number, timeZone?: string): string {
  return dayKey(new Date(at), timeZone);
}

/** Ano e mês (0–11) de um dia, andando `delta` meses. */
export function monthOf(day: string, delta = 0): { year: number; month: number } {
  const d = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + delta, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
}

export interface CalendarCell {
  day: string;
  date: number;
  inMonth: boolean;
}

/** Semanas do mês (domingo a sábado), com os dias vizinhos para completar. */
export function monthGrid(year: number, month: number): CalendarCell[][] {
  const first = Date.UTC(year, month, 1);
  const start = first - new Date(first).getUTCDay() * 86_400_000;
  const last = Date.UTC(year, month + 1, 0);
  const weeks: CalendarCell[][] = [];
  for (let t = start; t <= last; ) {
    const week: CalendarCell[] = [];
    for (let i = 0; i < 7; i++, t += 86_400_000) {
      const d = new Date(t);
      week.push({ day: d.toISOString().slice(0, 10), date: d.getUTCDate(), inMonth: d.getUTCMonth() === month });
    }
    weeks.push(week);
  }
  return weeks;
}

/** "dezembro de 2026". */
export function monthTitle(year: number, month: number): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(Date.UTC(year, month, 1)));
}

/** "sexta-feira, 25 de dezembro". */
export function dayTitle(day: string): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }).format(new Date(`${day}T12:00:00Z`));
}

/** Compromissos agrupados por dia, cada dia em ordem de horário. */
export function byDay<T extends Pick<Appointment, "scheduled_at">>(list: T[], timeZone?: string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const a of [...list].sort((x, y) => Date.parse(x.scheduled_at) - Date.parse(y.scheduled_at))) {
    const key = dayOf(a.scheduled_at, timeZone);
    map.set(key, [...(map.get(key) ?? []), a]);
  }
  return map;
}
