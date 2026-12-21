/**
 * Markdown simples → blocos, para mostrar o exame transcrito pela IA sem
 * HTML (a tela desenha os blocos como elementos React: nada vira HTML cru).
 * Aceita: títulos (#), parágrafos, listas (-, *, •, 1.), tabelas (| a | b |),
 * linha (---) e **negrito**. O resto aparece como texto.
 */

export type Inline = Array<{ text: string; bold: boolean }>;

export type Block =
  | { type: "h"; level: 1 | 2 | 3; text: Inline }
  | { type: "p"; text: Inline }
  | { type: "ul"; items: Inline[] }
  | { type: "ol"; items: Inline[] }
  | { type: "table"; head: Inline[]; rows: Inline[][] }
  | { type: "hr" };

/** "a **b** c" → [{a}, {b, negrito}, {c}]. */
export function parseInline(s: string): Inline {
  const out: Inline = [];
  const parts = s.split(/\*\*(.+?)\*\*/g);
  parts.forEach((text, i) => {
    if (text) out.push({ text, bold: i % 2 === 1 });
  });
  return out;
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => parseInline(c.trim()));

const isSeparator = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
const isTableRow = (line: string) => line.trim().startsWith("|");
const UL = /^\s*[-*•]\s+(.*)$/;
const OL = /^\s*\d+[.)]\s+(.*)$/;
const H = /^(#{1,6})\s+(.*)$/;

export function parseMarkdown(md: string): Block[] {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ type: "p", text: parseInline(para.join(" ")) });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      flush();
      continue;
    }
    const h = H.exec(line.trim());
    if (h) {
      flush();
      blocks.push({ type: "h", level: Math.min(3, h[1].length) as 1 | 2 | 3, text: parseInline(h[2].replace(/#+\s*$/, "").trim()) });
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flush();
      blocks.push({ type: "hr" });
      continue;
    }
    if (isTableRow(line) && i + 1 < lines.length && isSeparator(lines[i + 1])) {
      flush();
      const head = cells(line);
      const rows: Inline[][] = [];
      i += 2;
      while (i < lines.length && isTableRow(lines[i])) rows.push(cells(lines[i++]));
      i--;
      blocks.push({ type: "table", head, rows });
      continue;
    }
    const ul = UL.exec(line);
    const ol = ul ? null : OL.exec(line);
    if (ul || ol) {
      flush();
      const type: "ul" | "ol" = ul ? "ul" : "ol";
      const re = ul ? UL : OL;
      const items: Inline[] = [];
      while (i < lines.length && re.test(lines[i])) items.push(parseInline(re.exec(lines[i++])![1]));
      i--;
      blocks.push({ type, items });
      continue;
    }
    para.push(line.trim());
  }
  flush();
  return blocks;
}
