import assert from "node:assert/strict";
import { test } from "node:test";
import { appointmentPayload, DISCREET_BODY, dosePayload, timingSafeEqual, whenText, type DueDose } from "./reminders.ts";

const dose: DueDose = {
  medication_id: "7b7c88d4-bf8a-488c-a0fe-8b9315aa36d9",
  user_id: "u",
  name: "Losartana",
  dosage: "50 mg",
  scheduled_for: "2026-11-18 20:00:00+00",
  privacy: "discreet",
};

test("modo discreto não revela o remédio", () => {
  const p = dosePayload(dose);
  assert.equal(p.body, DISCREET_BODY);
  assert.ok(!JSON.stringify({ title: p.title, body: p.body }).includes("Losartana"));
  assert.deepEqual(p.dose, { medicationId: dose.medication_id, scheduledFor: "2026-11-18T20:00:00.000Z" });
  assert.equal(p.url, "medicamentos/");
  assert.equal(p.tag, `dose-${dose.medication_id}`);
});

test("modo detalhado mostra nome e dosagem", () => {
  assert.equal(dosePayload({ ...dose, privacy: "detailed" }).body, "Hora de tomar Losartana — 50 mg.");
  assert.equal(dosePayload({ ...dose, privacy: "detailed", dosage: null }).body, "Hora de tomar Losartana.");
});

test("timingSafeEqual", () => {
  assert.equal(timingSafeEqual("segredo-123", "segredo-123"), true);
  assert.equal(timingSafeEqual("segredo-123", "segredo-124"), false);
  assert.equal(timingSafeEqual("segredo", "segredo-123"), false);
  assert.equal(timingSafeEqual("", ""), true);
});

test("com assinatura, o lembrete leva o necessário para marcar sem abrir o app (sem o nome do remédio)", () => {
  const mark = { exp: 1, token: "t".repeat(43), markUrl: "https://x.supabase.co/functions/v1/marcar-dose" };
  const p = dosePayload(dose, mark);
  assert.deepEqual(p.dose, { medicationId: dose.medication_id, scheduledFor: "2026-11-18T20:00:00.000Z", ...mark });
  assert.ok(!JSON.stringify(p).includes("Losartana"));
});

test("lembrete da agenda: discreto por padrão, detalhado com nome e local, hoje/amanhã no fuso", () => {
  const now = new Date("2026-11-22T21:00:00.000Z"); // 18:00 em São Paulo
  const base = {
    appointment_id: "a0000000-0000-0000-0000-000000000001",
    user_id: "u",
    kind: "consultation" as const,
    title: "Cardiologista",
    location: "Clínica X",
    scheduled_at: "2026-11-23T11:00:00.000Z", // 08:00 do dia seguinte
    stage: "day" as const,
    privacy: "discreet" as const,
    timezone: "America/Sao_Paulo",
  };
  const discreet = appointmentPayload(base, now);
  assert.equal(discreet.body, "Você tem um compromisso de saúde amanhã às 08:00.");
  assert.ok(!JSON.stringify(discreet).includes("Cardiologista"));
  assert.equal(discreet.url, "agenda/detalhe/?id=a0000000-0000-0000-0000-000000000001");
  const detailed = appointmentPayload({ ...base, privacy: "detailed", stage: "soon", scheduled_at: "2026-11-22T22:30:00.000Z" }, now);
  assert.equal(detailed.body, "Consulta hoje às 19:30: Cardiologista · Clínica X.");
  assert.equal(detailed.title, "Klin · daqui a pouco");
  assert.equal(whenText("2026-11-25T11:00:00.000Z", now, "Fuso/Inexistente"), "25/11 às 08:00");
});
