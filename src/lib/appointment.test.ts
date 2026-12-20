import assert from "node:assert/strict";
import { test } from "node:test";
import { byDay, countdown, dayOf, dayTitle, isDayKey, monthGrid, monthOf, monthTitle, questionsContext, questionsRequest, splitAgenda, validateAppointment, whenLabel } from "./appointment.ts";

const NOW = Date.parse("2026-11-22T15:00:00.000Z");
const form = { kind: "consultation" as const, title: "  Cardiologista ", date: "2026-11-25", time: "08:30", location: " Clínica X ", notes: "", remind: true };

test("formulário: título obrigatório, data/hora válidas, campos opcionais vazios viram null", () => {
  const ok = validateAppointment(form, NOW);
  assert.ok("value" in ok);
  assert.equal(ok.value.title, "Cardiologista");
  assert.equal(ok.value.location, "Clínica X");
  assert.equal(ok.value.notes, null);
  assert.equal(new Date(ok.value.scheduled_at).getHours(), 8);
  const bad = validateAppointment({ ...form, title: " ", time: "" }, NOW);
  assert.ok("errors" in bad && bad.errors.title && bad.errors.when);
});

test("lista: próximos em ordem crescente (incluindo o que começou há pouco), passados do mais recente", () => {
  const at = (h: number) => ({ id: String(h), scheduled_at: new Date(NOW + h * 3_600_000).toISOString() });
  const { upcoming, past } = splitAgenda([at(48), at(-1), at(2), at(-30), at(-5)], NOW);
  assert.deepEqual(upcoming.map((x) => x.id), ["-1", "2", "48"]);
  assert.deepEqual(past.map((x) => x.id), ["-5", "-30"]);
});

test("textos de data: hoje/amanhã/ontem e contagem", () => {
  const tz = "America/Sao_Paulo";
  assert.equal(whenLabel("2026-11-22T20:00:00.000Z", NOW, tz), "Hoje, 17:00");
  assert.equal(whenLabel("2026-11-23T11:30:00.000Z", NOW, tz), "Amanhã, 08:30");
  assert.equal(whenLabel("2026-11-21T11:30:00.000Z", NOW, tz), "Ontem, 08:30");
  assert.match(whenLabel("2026-11-25T11:30:00.000Z", NOW, tz), /25\/11\/2026, 08:30/);
  assert.equal(countdown(new Date(NOW + 3 * 86_400_000).toISOString(), NOW), "em 3 dias");
  assert.equal(countdown(new Date(NOW + 90 * 60_000).toISOString(), NOW), "em 2 h");
  assert.equal(countdown(new Date(NOW + 42 * 3_600_000).toISOString(), NOW), "em 2 dias");
  assert.equal(countdown(new Date(NOW + 30 * 3_600_000).toISOString(), NOW), "em 1 dia");
  assert.equal(countdown(new Date(NOW - 2 * 60_000).toISOString(), NOW), "agora");
  assert.equal(countdown(new Date(NOW - 2 * 86_400_000).toISOString(), NOW), "há 2 dias");
});

test("pedido de perguntas: compromisso no topo e relatórios divididos no limite", () => {
  assert.match(questionsRequest("exam"), /este exame/);
  const text = questionsContext(
    { kind: "exam", title: "Exame de sangue", scheduled_at: "2026-11-25T11:30:00.000Z", location: null, notes: "Jejum de 8 h" },
    ["A".repeat(5000), "B".repeat(100)],
    3000,
  );
  assert.ok(text.startsWith("== Compromisso\nTipo: Exame\nCom/o quê: Exame de sangue"));
  assert.ok(text.includes("Anotações: Jejum de 8 h"));
  assert.ok(text.includes("[... cortado por tamanho]"));
  assert.ok(text.includes("B".repeat(100)));
  assert.ok(text.length <= 3000);
});

test("calendário: grade de domingo a sábado, com os dias vizinhos", () => {
  const dec = monthGrid(2026, 11); // dezembro de 2026 começa numa terça
  assert.equal(dec.length, 5);
  assert.deepEqual(dec[0].map((c) => c.date), [29, 30, 1, 2, 3, 4, 5]);
  assert.equal(dec[0][0].day, "2026-11-29");
  assert.equal(dec[0][0].inMonth, false);
  assert.equal(dec[0][2].day, "2026-12-01");
  assert.equal(dec.at(-1)!.at(-1)!.day, "2027-01-02");
  assert.ok(dec.every((w) => w.length === 7));
  assert.equal(monthGrid(2026, 1).length, 4); // fevereiro de 2026: dom 1 a sáb 28
  assert.equal(monthGrid(2026, 4).length, 6); // maio de 2026: começa na sexta, 31 dias
  assert.deepEqual(monthOf("2026-12-20", 1), { year: 2027, month: 0 });
  assert.deepEqual(monthOf("2026-01-31", -1), { year: 2025, month: 11 });
  assert.equal(monthTitle(2026, 11), "dezembro de 2026");
  assert.equal(dayTitle("2026-12-25"), "sexta-feira, 25 de dezembro");
  assert.ok(isDayKey("2026-12-25") && !isDayKey("2026-13-01") && !isDayKey("25/12/2026"));
});

test("calendário: compromissos agrupados pelo dia do fuso, em ordem de horário", () => {
  const tz = "America/Sao_Paulo";
  const list = [
    { id: "b", scheduled_at: "2026-12-25T18:00:00.000Z" },
    { id: "a", scheduled_at: "2026-12-25T11:00:00.000Z" },
    { id: "c", scheduled_at: "2026-12-26T01:30:00.000Z" }, // 22:30 do dia 25 em Brasília
    { id: "d", scheduled_at: "2026-12-26T12:00:00.000Z" },
  ];
  const map = byDay(list, tz);
  assert.deepEqual(map.get("2026-12-25")?.map((a) => a.id), ["a", "b", "c"]);
  assert.deepEqual(map.get("2026-12-26")?.map((a) => a.id), ["d"]);
  assert.equal(dayOf("2026-12-26T01:30:00.000Z", tz), "2026-12-25");
});
