import assert from "node:assert/strict";
import { test } from "node:test";
import { reportToText } from "./analysis.ts";
import { buildExamsReport, countWithoutText, type ExamForAi } from "./exam-report.ts";

const ex = (exam_date: string, extra: Partial<ExamForAi> = {}): ExamForAi => ({
  kind: "lab",
  title: `Exame ${exam_date}`,
  exam_date,
  place: null,
  notes: null,
  ai_summary: null,
  content_md: null,
  ...extra,
});

test("relatório dos exames: mais recente primeiro, com texto, resumo e anotações", () => {
  const doc = buildExamsReport(
    [
      ex("2026-01-10", { content_md: "| Glicose | 99 |" }),
      ex("2026-12-10", { title: "Hemograma", place: "Lab Central", notes: "em jejum", ai_summary: "Glicose acima.", content_md: "## Glicose\n| Glicose | 112 |" }),
      ex("2025-05-01"),
    ],
    new Date("2026-12-21T12:00:00Z"),
  );
  assert.deepEqual(doc.sections.map((s) => s.heading.slice(0, 10)), ["10/12/2026", "10/01/2026", "01/05/2025"]);
  const text = reportToText(doc);
  assert.match(text, /== 10\/12\/2026 — Hemograma/);
  assert.match(text, /Local: Lab Central/);
  assert.match(text, /Anotações da pessoa: em jejum/);
  assert.match(text, /Texto do exame: \n## Glicose\n\| Glicose \| 112 \|/);
  assert.match(text, /conteúdo deste exame não foi lido/);
  assert.equal(countWithoutText([ex("2026-01-01"), ex("2026-01-02", { ai_summary: "x" })]), 1);
});
