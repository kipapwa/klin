import assert from "node:assert/strict";
import { test } from "node:test";
import { isScannedPage, joinPages, pageText } from "./pdf-text.ts";

test("texto da página: junta os pedaços, quebra nas linhas e limpa os espaços", () => {
  const items = [
    { str: "Glicose", hasEOL: false },
    { str: "   ", hasEOL: false },
    { str: "90 mg/dL", hasEOL: true },
    { str: "", hasEOL: true },
    { str: "", hasEOL: true },
    { str: "", hasEOL: true },
    { str: "  Referência:\u00a0 70 a 99 ", hasEOL: true },
  ];
  assert.equal(pageText(items), "Glicose 90 mg/dL\n\nReferência: 70 a 99");
  assert.equal(pageText([]), "");
});

test("página escaneada: quase sem letras", () => {
  assert.equal(isScannedPage(""), true);
  assert.equal(isScannedPage("Página 1 de 2\n\n"), true);
  assert.equal(isScannedPage("HEMOGRAMA COMPLETO Hemácias 4,8 milhões/mm3 Hemoglobina 14 g/dL"), false);
});

test("páginas: marca cada uma, pula as vazias e corta no limite", () => {
  assert.equal(joinPages(["a", "", "c"], 1000), "[Página 1]\na\n\n[Página 3]\nc");
  assert.equal(joinPages(["", ""], 1000), "");
  assert.equal(joinPages(["x".repeat(50)], 20).length, 20);
});
