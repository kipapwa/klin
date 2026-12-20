/**
 * "Ler da foto do aparelho" (aba Pressão): reduz a foto no aparelho e manda
 * para a função ler-pressao, que devolve só os números. A foto não é
 * guardada em lugar nenhum; a medição só é salva depois que a pessoa confere.
 */
import { FunctionsHttpError } from "@supabase/supabase-js";

export interface BpFromPhoto {
  systolic: number;
  diastolic: number;
  pulse: number | null;
}

export class BpPhotoError extends Error {}

/** Lado maior da foto enviada: o visor fica nítido e o envio, leve (~200–500 KB). */
const MAX_SIDE = 1600;

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; done: () => void }> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, done: () => bitmap.close() };
  } catch {
    // Safari antigo: sem createImageBitmap para alguns formatos.
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  }
}

/** Foto → JPEG reduzido em base64 (sem o prefixo data:). */
export async function shrinkPhoto(file: Blob): Promise<{ image: string; mime: "image/jpeg" }> {
  let decoded;
  try {
    decoded = await decode(file);
  } catch {
    throw new BpPhotoError("Não consegui abrir essa imagem. Tire outra foto.");
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(decoded.width, decoded.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(decoded.width * scale));
  canvas.height = Math.max(1, Math.round(decoded.height * scale));
  canvas.getContext("2d")!.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
  decoded.done();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new BpPhotoError("Não consegui preparar a foto. Tente de novo.");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { image: btoa(binary), mime: "image/jpeg" };
}

/** A IA lê o visor. Gasta 1 da cota diária. Lança BpPhotoError com mensagem pronta. */
export async function readBpFromPhoto(file: Blob): Promise<BpFromPhoto> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new BpPhotoError("Sem internet: a leitura da foto precisa de conexão. Digite os números.");
  }
  const body = await shrinkPhoto(file);
  const { getSupabase } = await import("./supabase");
  const { data, error } = await getSupabase().functions.invoke<{ reading: BpFromPhoto | null }>("ler-pressao", { body });
  if (error) {
    let message = "A IA não conseguiu ler a foto. Tente de novo ou digite os números.";
    if (error instanceof FunctionsHttpError) {
      try {
        const b = (await error.context.json()) as { error?: unknown };
        if (typeof b.error === "string") message = b.error;
      } catch {
        // resposta sem JSON
      }
    } else if (typeof navigator !== "undefined" && navigator.onLine === false) {
      message = "Sem internet: a leitura da foto precisa de conexão. Digite os números.";
    }
    throw new BpPhotoError(message);
  }
  if (!data?.reading) {
    throw new BpPhotoError("Não deu para ler os números. Tire outra foto mais de perto, com o visor inteiro e sem reflexo, ou digite.");
  }
  return data.reading;
}
