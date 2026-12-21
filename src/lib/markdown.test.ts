import assert from "node:assert/strict";
import { test } from "node:test";
import { parseInline, parseMarkdown } from "./markdown.ts";

test("negrito", () => {
  assert.deepEqual(parseInline("Glicose **112** mg/dL"), [
    { text: "Glicose ", bold: false },
    { text: "112", bold: true },
    { text: " mg/dL", bold: false },
  ]);
});

test("títulos, tabela, listas, parágrafos e linha", () => {
  const md = [
    "## Hemograma",
    "",
    "| Exame | Resultado | Referência |",
    "|---|:---:|---|",
    "| Hemoglobina | **13,5** g/dL | 12 a 16 |",
    "| Leucócitos | 7.200 /mm³ | 4.000 a 11.000 |",
    "",
    "Material: sangue",
    "coletado em jejum.",
    "",
    "- item um",
    "- item dois",
    "1. primeiro",
    "---",
    "<b>sem html</b>",
  ].join("\n");
  const b = parseMarkdown(md);
  assert.deepEqual(b.map((x) => x.type), ["h", "table", "p", "ul", "ol", "hr", "p"]);
  const table = b[1] as Extract<(typeof b)[number], { type: "table" }>;
  assert.equal(table.head.length, 3);
  assert.equal(table.rows.length, 2);
  assert.deepEqual(table.rows[0][1], [{ text: "13,5", bold: true }, { text: " g/dL", bold: false }]);
  assert.deepEqual((b[2] as { text: unknown }).text, [{ text: "Material: sangue coletado em jejum.", bold: false }]);
  // HTML vira texto comum (a tela não interpreta).
  assert.deepEqual((b[6] as { text: unknown }).text, [{ text: "<b>sem html</b>", bold: false }]);
});

test("linha com | sem separador é parágrafo", () => {
  assert.deepEqual(parseMarkdown("| só isso |").map((x) => x.type), ["p"]);
});
