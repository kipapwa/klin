/**
 * Reserva da leitura do PDF (navegador): o Groq não lê PDF, então o aparelho
 * tira o texto do PDF com o pdf.js e manda junto, para o caso de o Gemini
 * falhar. Página escaneada (sem texto) vira foto (JPEG), que o Groq de visão lê.
 *
 * O pdf.js só é baixado quando há PDF (import dinâmico) e roda num Worker do
 * próprio site (a CSP aceita `worker-src 'self'`). Nada sai do aparelho aqui.
 */

/** Pedaço de texto do pdf.js (só o que usamos). */
export interface PdfTextItem {
  str: string;
  hasEOL?: boolean;
}

/** Página com menos letras que isso é tratada como escaneada (imagem). */
export const SCANNED_PAGE_CHARS = 40;

/** Pedaços de texto de uma página → linhas (sem espaços sobrando nem linhas vazias repetidas). */
export function pageText(items: readonly PdfTextItem[]): string {
  let out = "";
  for (const it of items) {
    out += it.str;
    if (it.hasEOL) out += "\n";
  }
  return out
    .split("\n")
    .map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Letras de verdade (sem espaços): decide se a página tem texto ou é só imagem. */
export const isScannedPage = (text: string): boolean => text.replace(/\s+/g, "").length < SCANNED_PAGE_CHARS;

/** Páginas → um texto só, com a marca de cada página, cortado em `max` letras. */
export function joinPages(pages: readonly string[], max: number): string {
  const parts = pages.map((t, i) => (t ? `[Página ${i + 1}]\n${t}` : "")).filter(Boolean);
  const all = parts.join("\n\n");
  return all.length <= max ? all : all.slice(0, max);
}

export interface PdfBackup {
  /** Texto das páginas que têm texto ("" se nenhuma). */
  text: string;
  /** Páginas escaneadas desenhadas como JPEG (até `maxImages`). */
  images: Blob[];
}

type PdfJs = typeof import("pdfjs-dist");
let pdfjs: Promise<PdfJs> | null = null;

function loadPdfJs(): Promise<PdfJs> {
  pdfjs ??= import("pdfjs-dist").then((lib) => {
    if (!lib.GlobalWorkerOptions.workerPort) {
      lib.GlobalWorkerOptions.workerPort = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
    }
    return lib;
  });
  pdfjs.catch(() => {
    pdfjs = null;
  });
  return pdfjs;
}

/** Lado maior da página desenhada: legível para a IA sem pesar demais. */
const PAGE_SIDE = 1600;

/**
 * PDF → texto das páginas + fotos das páginas escaneadas. Lança se o pdf.js não
 * abre o arquivo (ex.: PDF com senha); quem chama segue sem reserva.
 */
export async function pdfBackup(blob: Blob, { maxText, maxImages }: { maxText: number; maxImages: number }): Promise<PdfBackup> {
  const lib = await loadPdfJs();
  const task = lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), useSystemFonts: true });
  try {
    const doc = await task.promise;
    const texts: string[] = [];
    const images: Blob[] = [];
    let chars = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const text = pageText((await page.getTextContent()).items as PdfTextItem[]);
      if (!isScannedPage(text)) {
        texts.push(text);
        chars += text.length;
      } else {
        texts.push("");
        if (images.length < maxImages) {
          const image = await renderPage(page).catch(() => null);
          if (image) images.push(image);
        }
      }
      page.cleanup();
      if (chars >= maxText && images.length >= maxImages) break;
    }
    return { text: joinPages(texts, maxText), images };
  } finally {
    void task.destroy();
  }
}

async function renderPage(page: import("pdfjs-dist").PDFPageProxy): Promise<Blob> {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(3, PAGE_SIDE / Math.max(base.width, base.height)) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport, background: "#ffffff" }).promise;
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
  canvas.width = canvas.height = 0;
  if (!blob) throw new Error("toBlob falhou");
  return blob;
}
