import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanFileName, examDateLabel, examMime, filterExams, groupByYear, sizeLabel, validateExam, type Exam } from "./exam.ts";

const form = { kind: "lab" as const, title: "  Hemograma ", date: "2026-12-10", place: " Lab X ", notes: "" };

test("formulário: nome, data (não futura) e ao menos um arquivo", () => {
  const ok = validateExam(form, 1, "2026-12-20");
  assert.ok("value" in ok);
  assert.deepEqual(ok.value, { kind: "lab", title: "Hemograma", exam_date: "2026-12-10", place: "Lab X", notes: null });
  const bad = validateExam({ ...form, title: " ", date: "2026-12-21" }, 0, "2026-12-20");
  assert.ok("errors" in bad);
  assert.match(bad.errors.title!, /nome do exame/);
  assert.match(bad.errors.date!, /futuro/);
  assert.match(bad.errors.files!, /Anexe/);
  const noDate = validateExam({ ...form, date: "" }, 1, "2026-12-20");
  assert.ok("errors" in noDate && noDate.errors.date === "Escolha a data do exame.");
  const many = validateExam(form, 21, "2026-12-20");
  assert.ok("errors" in many && /No máximo 20/.test(many.errors.files!));
});

test("arquivos: PDF e imagens aceitos (também pela extensão), o resto recusado", () => {
  assert.equal(examMime({ name: "a.pdf", type: "application/pdf" }), "application/pdf");
  assert.equal(examMime({ name: "IMG_1.HEIC", type: "" }), "image/heic");
  assert.equal(examMime({ name: "foto.jpg", type: "image/jpg" }), "image/jpeg");
  assert.equal(examMime({ name: "laudo.pdf", type: "application/octet-stream" }), "application/pdf");
  assert.equal(examMime({ name: "x.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }), null);
  assert.equal(examMime({ name: "x.gif", type: "image/gif" }), null);
  assert.equal(cleanFileName("C:\\fakepath\\hemo\u0007grama.pdf"), "hemograma.pdf");
  assert.equal(cleanFileName("   "), "arquivo");
  assert.equal(sizeLabel(300), "1 KB");
  assert.equal(sizeLabel(850 * 1024), "850 KB");
  assert.equal(sizeLabel(2.44 * 1024 * 1024), "2,4 MB");
  assert.equal(examDateLabel("2026-12-10"), "10/12/2026");
});

const ex = (id: string, exam_date: string, extra: Partial<Exam> = {}): Exam => ({
  id, kind: "lab", title: id, exam_date, place: null, notes: null, files: [], created_at: `${exam_date}T10:00:00Z`, ...extra,
});

test("lista: por ano, mais recente primeiro; busca sem acento e filtro por tipo", () => {
  const list = [
    ex("b", "2025-03-01"),
    ex("a", "2026-12-10", { title: "Ultrassom do abdômen", kind: "imaging", place: "Clínica Sol" }),
    ex("c", "2026-01-05", { title: "Glicemia", notes: "em jejum", files: [{ path: "u/c/1.pdf", name: "glicose-jan.pdf", mime: "application/pdf", size: 10 }] }),
  ];
  assert.deepEqual(groupByYear(list).map((g) => [g.year, g.items.map((e) => e.id)]), [["2026", ["a", "c"]], ["2025", ["b"]]]);
  assert.deepEqual(filterExams(list, "abdomen", null).map((e) => e.id), ["a"]);
  assert.deepEqual(filterExams(list, "SOL ultra", null).map((e) => e.id), ["a"]);
  assert.deepEqual(filterExams(list, "glicose", null).map((e) => e.id), ["c"]);
  assert.deepEqual(filterExams(list, "jejum", "imaging"), []);
  assert.deepEqual(filterExams(list, "", "lab").map((e) => e.id), ["b", "c"]);
});
