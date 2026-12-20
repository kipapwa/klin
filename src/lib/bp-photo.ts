/**
 * "Ler da foto do aparelho" (aba Pressão): reduz a foto no aparelho e manda
 * para a função ler-pressao, que devolve só os números. A foto não é
 * guardada em lugar nenhum; a medição só é salva depois que a pessoa confere.
 */
import { FunctionsHttpError } from "@supabase/supabase-js";
import { blobToBase64, shrinkImage } from "./image";

export interface BpFromPhoto {
  systolic: number;
  diastolic: number;
  pulse: number | null;
}

export class BpPhotoError extends Error {}

/** Lado maior da foto enviada: o visor fica nítido e o envio, leve (~200–500 KB). */
const MAX_SIDE = 1600;

/** Foto → JPEG reduzido em base64 (sem o prefixo data:). */
export async function shrinkPhoto(file: Blob): Promise<{ image: string; mime: "image/jpeg" }> {
  let jpeg: Blob;
  try {
    jpeg = await shrinkImage(file, MAX_SIDE, 0.85);
  } catch {
    throw new BpPhotoError("Não consegui abrir essa imagem. Tire outra foto.");
  }
  return { image: await blobToBase64(jpeg), mime: "image/jpeg" };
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
