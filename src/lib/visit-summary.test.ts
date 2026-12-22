import assert from "node:assert/strict";
import { test } from "node:test";
import type { Appointment } from "./appointment.ts";
import type { BpReading } from "./blood-pressure.ts";
import type { Exam } from "./exam.ts";
import type { MedicalRecord, Medication } from "./types.ts";
import { buildVisitSummary, outOfRange, periodStart, previousVisit, visitSummaryFilename } from "./visit-summary.ts";

const TZ = "America/Sao_Paulo";
const NOW = new Date("2026-12-22T15:00:00Z");
const DAY = 86_400_000;
const appt = (over: Partial<Appointment>): Appointment => ({
  id: "a0",
  kind: "consultation",
  title: "Cardiologista",
  scheduled_at: "2026-12-28T12:00:00Z",
  location: "Clínica Sol",
  notes: null,
  questions: "Posso diminuir o remédio?",
  record_id: null,
  remind: true,
  ...over,
});
const record = (over: Partial<MedicalRecord>): MedicalRecord => ({
  id: "r1",
  title: "Dor de cabeça",
  recorded_at: "2026-12-10T13:00:00Z",
  category: "symptom",
  severity: "routine",
  status: "ready",
  chief_complaint: "Dor de cabeça há 2 dias",
  history: null,
  observations: null,
  plan: "Repouso",
  transcript: null,
  icd10_codes: [],
  alert_signs: [],
  follow_up_in_days: null,
  follow_up_date: null,
  audio_path: null,
  audio_duration_s: null,
  ai_provider: "gemini",
  processed_at: null,
  ...over,
});
const losartana: Medication = {
  id: "m1",
  name: "Losartana",
  dosage: "50 mg",
  instructions: null,
  interval_hours: 24,
  duration_days: null,
  starts_at: "2026-12-01T10:00:00Z",
  ends_at: null,
  next_dose_at: "2026-12-23T10:00:00Z",
  source: "manual",
  is_active: true,
  notifications_enabled: true,
};
const bp = (measured_at: string, systolic: number, diastolic: number): BpReading => ({ id: measured_at, measured_at, systolic, diastolic, pulse: 70, note: null }) as BpReading;
const exam = (over: Partial<Exam>): Exam =>
  ({ id: "e1", kind: "lab", title: "Hemograma", exam_date: "2026-12-15", place: "Lab Vida", notes: null, files: [], ai_summary: null, created_at: "", updated_at: "", ...over }) as Exam;

test("período: desde a última consulta/retorno que já passou; sem ela, 90 dias", () => {
  const current = appt({});
  const list = [
    current,
    appt({ id: "old", kind: "follow_up", title: "Retorno", scheduled_at: "2026-11-01T12:00:00Z" }),
    appt({ id: "older", scheduled_at: "2026-06-01T12:00:00Z" }),
    appt({ id: "exam", kind: "exam", title: "Sangue", scheduled_at: "2026-12-01T12:00:00Z" }),
    appt({ id: "future", scheduled_at: "2027-01-10T12:00:00Z" }),
  ];
  const prev = previousVisit(current, list, NOW.getTime());
  assert.equal(prev?.id, "old");
  assert.equal(periodStart("ultima", prev, NOW.getTime()).from, Date.parse("2026-11-01T12:00:00Z"));
  assert.equal(periodStart("ultima", null, NOW.getTime()).from, NOW.getTime() - 90 * DAY);
  assert.equal(periodStart(30, prev, NOW.getTime()).from, NOW.getTime() - 30 * DAY);
  assert.equal(periodStart(30, prev, NOW.getTime()).since, null);
  // Consulta de 2 anos atrás: no máximo 1 ano.
  const ancient = appt({ id: "x", scheduled_at: "2024-01-01T12:00:00Z" });
  assert.equal(periodStart("ultima", ancient, NOW.getTime()).from, NOW.getTime() - 365 * DAY);
});

test("fora da referência: só os itens do resumo do exame", () => {
  assert.equal(outOfRange("Tudo normal.\n\nFora da referência:\n• Glicose: 112 mg/dL — acima\n• LDL: 160 — acima"), "Glicose: 112 mg/dL — acima\nLDL: 160 — acima");
  assert.equal(outOfRange("Tudo normal."), null);
  assert.equal(outOfRange(null), null);
});

test("resumo: perguntas, remédios com adesão, registros, pressão e exames do período", () => {
  const from = Date.parse("2026-11-01T12:00:00Z");
  const logs = [
    { id: "l1", medication_id: "m1", scheduled_for: "2026-12-20T10:00:00Z", status: "taken" as const, taken_at: null },
    { id: "l2", medication_id: "m1", scheduled_for: "2026-12-21T10:00:00Z", status: "taken" as const, taken_at: null },
  ];
  const doc = buildVisitSummary({
    appointment: appt({ notes: "Levar exames" }),
    since: appt({ id: "old", kind: "follow_up", title: "Retorno", scheduled_at: "2026-11-01T12:00:00Z" }),
    from,
    records: [
      record({}),
      record({ id: "r2", title: "Falta de ar", severity: "critical", recorded_at: "2026-12-12T13:00:00Z", chief_complaint: "Falta de ar ao subir escada" }),
      record({ id: "old", title: "Antigo", recorded_at: "2026-10-01T13:00:00Z" }),
    ],
    medications: [
      losartana,
      { ...losartana, id: "m2", name: "Amoxicilina", is_active: false, next_dose_at: null, starts_at: "2026-11-05T10:00:00Z", ends_at: "2026-11-12T10:00:00Z" },
    ],
    logs: logs as never,
    readings: [bp("2026-12-20T11:00:00Z", 150, 95), bp("2026-12-21T11:00:00Z", 120, 80), bp("2026-10-01T11:00:00Z", 200, 120)],
    exams: [
      exam({ ai_summary: "Quase tudo normal.\n\nFora da referência:\n• Glicose: 112 mg/dL — acima" }),
      exam({ id: "e2", title: "Raio-X", exam_date: "2026-12-01", place: null, ai_summary: "Sem alterações." }),
      exam({ id: "e3", title: "Antigo", exam_date: "2026-09-01" }),
    ],
    email: null,
    generatedAt: NOW,
    timeZone: TZ,
  });
  assert.equal(doc.title, "Resumo para a consulta");
  assert.match(doc.meta[0], /^Consulta: Cardiologista - 28\/12\/2026.*09:00 - Clínica Sol$/);
  assert.match(doc.meta[1], /01\/11\/2026 a 22\/12\/2026 \(desde retorno "Retorno"\)/);
  assert.ok(doc.meta.some((m) => m.includes("1 registro com alerta")));

  const sec = (h: string) => doc.sections.find((s) => s.heading.startsWith(h))!;
  assert.deepEqual(sec("Perguntas").blocks.map((b) => b.label), ["Anotações", "Perguntas"]);
  const meds = sec("Remédios").blocks;
  assert.equal(meds[0].label, "Losartana (50 mg)");
  assert.match(meds[0].text, /tomou 2 de \d+ doses no período/);
  assert.match(meds[1].text, /Amoxicilina \(50 mg\) até 12\/11\/2026/);
  const recs = sec("Registros do período (2)");
  assert.equal(recs.alert, true);
  assert.match(recs.blocks[0].label!, /Falta de ar/);
  assert.match(recs.blocks[0].text, /^ALERTA - Falta de ar ao subir escada - Conduta: Repouso$/);
  const p = sec("Pressão").blocks[0].text;
  assert.match(p, /^2 medições\. Média 135\/88 mmHg/);
  assert.match(p, /Mais alta: 150\/95/);
  assert.match(p, /1 medição em 140\/90 ou mais/);
  const ex = sec("Exames do período (2)").blocks;
  assert.equal(ex[0].label, "15/12/2026 · Hemograma · Lab Vida");
  assert.equal(ex[0].text, "Fora da referência:\nGlicose: 112 mg/dL — acima");
  assert.equal(ex[1].text, "Nenhum valor fora da referência apontado.");
  assert.equal(visitSummaryFilename(NOW), "klin-resumo-consulta-2026-12-22.pdf");
});

test("resumo vazio: cada parte diz que não há nada", () => {
  const doc = buildVisitSummary({
    appointment: appt({ questions: null }),
    since: null,
    from: NOW.getTime() - 90 * DAY,
    records: [],
    medications: [],
    logs: [],
    readings: [],
    exams: [],
    email: "a@b.c",
    generatedAt: NOW,
    timeZone: TZ,
  });
  assert.match(doc.meta[1], /\(últimos 90 dias\)/);
  const texts = doc.sections.map((s) => s.blocks[0].text);
  assert.match(texts[0], /Nenhuma pergunta anotada/);
  assert.deepEqual(texts.slice(1), [
    "Nenhum remédio em uso registrado no app.",
    "Nada registrado no período.",
    "Nenhuma medição no período.",
    "Nenhum exame guardado no período.",
  ]);
});
