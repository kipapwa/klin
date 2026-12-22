import { buildPressureReport, pressureReportFilename } from "./blood-pressure";
import { listReadingsSince } from "./pressure";
import { listLogsSince, listMedications } from "./medications";
import { buildMedicationReport, medicationReportFilename } from "./medication-report";
import { deviceTimeZone } from "./profile";
import { getRecordsForReport, getRecordsSince, UserFacingError } from "./records";
import { buildReport, reportFilename, type ReportDoc } from "./report";
import { downloadBlob, renderReportPdf } from "./report-pdf";
import { getSupabase } from "./supabase";

/**
 * Relatório pronto: o MESMO conteúdo vai para a prévia na tela e para o PDF.
 * Tudo é montado no aparelho.
 */
export interface PreparedReport {
  doc: ReportDoc;
  filename: string;
}

/** Relatório clínico dos registros indicados. */
export async function prepareRecordsReport(recordIds: string[], filtersDescription: string | null): Promise<PreparedReport> {
  const [records, medications, session] = await Promise.all([
    getRecordsForReport(recordIds),
    listMedications(),
    getSupabase().auth.getSession(),
  ]);
  const now = new Date();
  return {
    doc: buildReport({
      records,
      medications,
      email: session.data.session?.user.email ?? null,
      filtersDescription,
      generatedAt: now,
    }),
    filename: reportFilename(now),
  };
}

/** Relatório de remédios (todos, ou só `onlyId`) com o histórico dos últimos `days` dias. */
export async function prepareMedicationReport(days: number, onlyId?: string): Promise<PreparedReport> {
  const now = new Date();
  const [medications, logs, session] = await Promise.all([
    listMedications(),
    listLogsSince(new Date(now.getTime() - days * 86_400_000)),
    getSupabase().auth.getSession(),
  ]);
  return {
    doc: buildMedicationReport({
      medications: onlyId ? medications.filter((m) => m.id === onlyId) : medications,
      logs,
      days,
      email: session.data.session?.user.email ?? null,
      generatedAt: now,
      timeZone: deviceTimeZone(),
    }),
    filename: medicationReportFilename(now),
  };
}

/** Desenha o PDF do relatório já montado e baixa. */
export async function downloadReport(report: PreparedReport): Promise<void> {
  downloadBlob(await renderReportPdf(report.doc), report.filename);
}

/** Relatório de pressão dos últimos `days` dias. */
export async function preparePressureReport(days: number): Promise<PreparedReport> {
  const now = new Date();
  const [readings, session] = await Promise.all([
    listReadingsSince(new Date(now.getTime() - days * 86_400_000)),
    getSupabase().auth.getSession(),
  ]);
  return {
    doc: buildPressureReport({
      readings,
      days,
      email: session.data.session?.user.email ?? null,
      generatedAt: now,
      timeZone: deviceTimeZone(),
    }),
    filename: pressureReportFilename(now),
  };
}

/** Exames (todos os da lista na tela, ou um só) com o texto de cada um, para a IA. */
export async function prepareExamsReport(ids: string[] | null): Promise<PreparedReport> {
  const [{ getExamsForAi }, { buildExamsReport }] = await Promise.all([import("./exams"), import("./exam-report")]);
  const exams = await getExamsForAi(ids);
  return { doc: buildExamsReport(exams, new Date()), filename: "klin-exames.pdf" };
}

/**
 * Resumo para levar à consulta `appointmentId`: o que aconteceu no período
 * (desde a última consulta/retorno, ou os últimos `period` dias).
 */
export async function prepareVisitSummary(appointmentId: string, period: import("./visit-summary").VisitPeriod): Promise<PreparedReport> {
  const [{ listAppointments }, { listExams }, vs] = await Promise.all([import("./appointments"), import("./exams"), import("./visit-summary")]);
  const now = new Date();
  const appointments = await listAppointments();
  const appointment = appointments.find((a) => a.id === appointmentId);
  if (!appointment) throw new UserFacingError("Compromisso não encontrado.");
  const previous = vs.previousVisit(appointment, appointments, now.getTime());
  const { from, since } = vs.periodStart(period, previous, now.getTime());
  const start = new Date(from);
  const [records, medications, logs, readings, exams, session] = await Promise.all([
    getRecordsSince(start),
    listMedications(),
    listLogsSince(start),
    listReadingsSince(start),
    listExams(),
    getSupabase().auth.getSession(),
  ]);
  return {
    doc: vs.buildVisitSummary({
      appointment,
      since,
      from,
      records,
      medications,
      logs,
      readings,
      exams,
      email: session.data.session?.user.email ?? null,
      generatedAt: now,
      timeZone: deviceTimeZone(),
    }),
    filename: vs.visitSummaryFilename(now),
  };
}
