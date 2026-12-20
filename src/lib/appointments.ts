/** Agenda (`appointments`, só do dono pelo RLS). Regras puras em ./appointment. */
import type { Appointment, AppointmentInput } from "./appointment";
import { questionsContext, questionsRequest } from "./appointment";
import { askAi, reportToText } from "./analysis";
import { prepareMedicationReport, preparePressureReport, prepareRecordsReport } from "./export-report";
import { getSupabase } from "./supabase";
import { isNetworkFailure, listRecords, UserFacingError } from "./records";

const COLUMNS = "id, kind, title, scheduled_at, location, notes, questions, record_id, remind";

const fail = (what: string, error: { code?: string } | null) =>
  isNetworkFailure(error)
    ? new UserFacingError("Sem internet. Tente de novo quando a conexão voltar.")
    : new UserFacingError(`Não foi possível ${what}${error?.code ? ` (código ${error.code})` : ""}.`);

/** Compromissos do último ano em diante. */
export async function listAppointments(): Promise<Appointment[]> {
  const since = new Date(Date.now() - 366 * 86_400_000).toISOString();
  const { data, error } = await getSupabase()
    .from("appointments")
    .select(COLUMNS)
    .gte("scheduled_at", since)
    .order("scheduled_at", { ascending: true })
    .limit(500);
  if (error) throw fail("carregar a agenda", error);
  return (data ?? []) as Appointment[];
}

export async function getAppointment(id: string): Promise<Appointment | null> {
  const { data, error } = await getSupabase().from("appointments").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw fail("carregar o compromisso", error);
  return (data as Appointment | null) ?? null;
}

export async function saveAppointment(input: AppointmentInput & { record_id?: string | null }, id?: string): Promise<Appointment> {
  const supabase = getSupabase();
  const q = id ? supabase.from("appointments").update(input).eq("id", id) : supabase.from("appointments").insert(input);
  const { data, error } = await q.select(COLUMNS).single();
  if (error || !data) throw fail("salvar o compromisso", error);
  return data as Appointment;
}

export async function saveQuestions(id: string, questions: string): Promise<void> {
  const { error } = await getSupabase()
    .from("appointments")
    .update({ questions: questions.trim().slice(0, 4000) || null })
    .eq("id", id);
  if (error) throw fail("salvar as perguntas", error);
}

export async function deleteAppointment(id: string): Promise<void> {
  const { error } = await getSupabase().from("appointments").delete().eq("id", id);
  if (error) throw fail("apagar o compromisso", error);
}

/**
 * A IA monta as perguntas para levar ao médico com base nos registros dos
 * últimos 90 dias, nos remédios e na pressão do último mês. Gasta 1 da cota.
 */
export async function generateQuestions(a: Appointment): Promise<string> {
  const records = await listRecords({}, 30);
  const since = Date.now() - 90 * 86_400_000;
  const recent = records.filter((r) => Date.parse(r.recorded_at) >= since).map((r) => r.id);
  const reports = await Promise.all([
    recent.length ? prepareRecordsReport(recent, "últimos 90 dias") : null,
    prepareMedicationReport(30),
    preparePressureReport(30),
  ]);
  const texts = reports.filter((r) => r !== null).map((r) => reportToText(r.doc));
  const { answer } = await askAi("appointment", questionsRequest(a.kind), questionsContext(a, texts));
  return answer.slice(0, 4000);
}
