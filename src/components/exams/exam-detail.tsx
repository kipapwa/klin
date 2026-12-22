"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { AskAiButton } from "@/components/ai/ask-ai";
import { useConfirm } from "@/components/ui/confirm";
import { PencilIcon } from "@/components/ui/icons";
import { Markdown } from "@/components/ui/markdown";
import { Spinner } from "@/components/ui/spinner";
import { useScreen } from "@/hooks/use-screen";
import { EXAM_KIND_ICON, EXAM_KIND_LABEL, examDateLabel, isImage, sizeLabel, type Exam, type ExamFile } from "@/lib/exam";
import { deleteExam, downloadExamFile, getExam, signedExamUrl } from "@/lib/exams";
import { prepareExamsReport } from "@/lib/export-report";
import { UserFacingError } from "@/lib/records";
import { forgetScreen, readScreen, writeScreen } from "@/lib/screen-cache";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const button = "rounded-xl border border-zinc-300 px-3 py-2 text-sm font-medium hover:bg-zinc-50 disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-800";
const messageOf = (err: unknown, fallback: string) => (err instanceof UserFacingError ? err.message : fallback);

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** O exame transcrito pela IA: fechado por padrão (pode ser longo), com "Copiar texto". */
function ExamText({ source }: { source: string }) {
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(source);
      setCopied("ok");
    } catch {
      setCopied("fail");
    }
  }
  return (
    <details className="group rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <summary className="cursor-pointer font-semibold">📝 Exame em texto</summary>
      <div className="mt-3">
        <Markdown source={source} />
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" className={button} onClick={() => void copy()}>
          Copiar texto
        </button>
        {copied ? (
          <span role="status" className="text-xs text-zinc-500">
            {copied === "ok" ? "Copiado ✓" : "Não deu para copiar neste aparelho."}
          </span>
        ) : null}
      </div>
      <p className="mt-2 text-[11px] text-zinc-500">Transcrito pela IA a partir dos arquivos: pode ter erros. Na dúvida, confira o original abaixo.</p>
    </details>
  );
}

/** Foto do resultado na tela: baixada pelo app (CSP só aceita imagem local/blob). */
function ExamImage({ file }: { file: ExamFile }) {
  const [state, setState] = useState<{ path: string; url: string } | { path: string; error: true } | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    downloadExamFile(file.path)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setState({ path: file.path, url });
      })
      .catch(() => !cancelled && setState({ path: file.path, error: true }));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file.path]);

  if (!state || state.path !== file.path) {
    return (
      <div className="flex h-40 items-center justify-center rounded-xl bg-zinc-100 dark:bg-zinc-800">
        <Spinner label="Carregando a foto…" />
      </div>
    );
  }
  if ("error" in state) return <p className="rounded-xl bg-zinc-100 p-4 text-sm text-zinc-600 dark:bg-zinc-800">Não foi possível mostrar a foto. Use Abrir ou Baixar.</p>;
  // eslint-disable-next-line @next/next/no-img-element -- blob local
  return <img src={state.url} alt={file.name} className="pode-zoom w-full rounded-xl border border-zinc-200 bg-white object-contain dark:border-zinc-800" />;
}

function FileCard({ file, onError }: { file: ExamFile; onError: (msg: string | null) => void }) {
  const [busy, setBusy] = useState<"open" | "save" | null>(null);

  async function open() {
    onError(null);
    // Janela aberta já no toque (senão o navegador bloqueia); o endereço chega depois.
    const win = window.open("", "_blank");
    setBusy("open");
    try {
      const url = await signedExamUrl(file.path);
      if (win) {
        win.opener = null;
        win.location.href = url;
      } else {
        window.location.href = url;
      }
    } catch (err) {
      win?.close();
      onError(messageOf(err, "Não foi possível abrir o arquivo."));
    }
    setBusy(null);
  }

  async function save() {
    onError(null);
    setBusy("save");
    try {
      saveBlob(await downloadExamFile(file.path), file.name);
    } catch (err) {
      onError(messageOf(err, "Não foi possível baixar o arquivo."));
    }
    setBusy(null);
  }

  return (
    <li className="flex flex-col gap-2 rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
      {isImage(file.mime) && file.mime !== "image/heic" && file.mime !== "image/heif" ? <ExamImage file={file} /> : null}
      <div className="flex items-center gap-2">
        <span aria-hidden className="text-xl">
          {isImage(file.mime) ? "🖼️" : "📄"}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{file.name}</span>
          <span className="block text-xs text-zinc-500">
            {file.mime === "application/pdf" ? "PDF" : "Foto"} · {sizeLabel(file.size)}
          </span>
        </span>
        <button type="button" className={button} disabled={busy !== null} onClick={() => void open()} aria-label={`Abrir ${file.name}`}>
          {busy === "open" ? "Abrindo…" : "Abrir"}
        </button>
        <button type="button" className={button} disabled={busy !== null} onClick={() => void save()} aria-label={`Baixar ${file.name}`}>
          {busy === "save" ? "…" : "Baixar"}
        </button>
      </div>
    </li>
  );
}

export function ExamDetail() {
  const id = useSearchParams().get("id") ?? "";
  const valid = UUID_RE.test(id);
  const router = useRouter();
  const confirm = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const screen = useScreen<Exam | null>(`exame:${id}`, () => (valid ? getExam(id) : Promise.resolve(null)), {
    seed: valid ? (readScreen<Exam[]>("exames")?.find((e) => e.id === id) ?? undefined) : null,
  });

  if (screen.loading) return <Spinner label="Carregando…" />;
  if (screen.data === null) return <p className="text-sm">Exame não encontrado.</p>;
  if (!screen.data) return <p role="alert" className="text-sm text-red-700">{screen.error}</p>;
  const e = screen.data;

  async function remove() {
    const n = e.files.length;
    if (!(await confirm({ title: "Apagar este exame?", message: `${n ? `O${n > 1 ? `s ${n} arquivos` : " arquivo"} também ${n > 1 ? "serão apagados" : "será apagado"}. ` : ""}Não dá para desfazer.`, confirmLabel: "Apagar", tone: "danger", icon: "🗑️" }))) return;
    setError(null);
    try {
      await deleteExam(e);
      forgetScreen(`exame:${e.id}`);
      const list = readScreen<Exam[]>("exames");
      if (list) writeScreen("exames", list.filter((x) => x.id !== e.id));
      router.replace("/exames/");
    } catch (err) {
      setError(messageOf(err, "Não foi possível apagar o exame."));
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start gap-3">
          <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-2xl dark:bg-zinc-800">
            {EXAM_KIND_ICON[e.kind]}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{EXAM_KIND_LABEL[e.kind]}</p>
            <h1 className="break-words text-xl font-semibold">{e.title}</h1>
          </div>
          <Link href={`/exames/editar/?id=${e.id}`} aria-label="Editar exame" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-300 dark:border-zinc-700">
            <PencilIcon size={18} />
          </Link>
        </div>
        <dl className="mt-4 flex flex-col gap-2 text-sm">
          <div>
            <dt className="text-xs text-zinc-500">Data do exame</dt>
            <dd className="font-medium">{examDateLabel(e.exam_date)}</dd>
          </div>
          {e.place ? (
            <div>
              <dt className="text-xs text-zinc-500">Laboratório ou clínica</dt>
              <dd className="break-words">{e.place}</dd>
            </div>
          ) : null}
        </dl>
        {e.notes ? (
          <div className="mt-3 rounded-xl bg-amber-50 p-3 text-sm dark:bg-amber-950">
            <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">Anotações</p>
            <p className="mt-1 whitespace-pre-line break-words">{e.notes}</p>
          </div>
        ) : null}
      </section>

      {e.ai_summary ? (
        <section aria-label="Resumo da IA" className="rounded-2xl border border-teal-200 bg-teal-50/60 p-4 dark:border-teal-900 dark:bg-teal-950/40">
          <h2 className="text-sm font-semibold">✨ Resumo da IA</h2>
          <p className="mt-1.5 whitespace-pre-line break-words text-sm">{e.ai_summary}</p>
          <p className="mt-2 text-[11px] text-zinc-500">Não substitui a avaliação do seu médico.</p>
        </section>
      ) : null}
      {e.content_md ? <ExamText source={e.content_md} /> : null}
      {e.content_md || e.ai_summary ? (
        <AskAiButton
          scope="exams"
          label="sobre este exame"
          prepare={() => prepareExamsReport([e.id])}
          scopeNote="A IA vai ler este exame: o texto, o resumo e as suas anotações."
        />
      ) : (
        <p className="rounded-2xl border border-dashed border-zinc-300 p-4 text-sm text-zinc-500 dark:border-zinc-700">
          Para perguntar à IA sobre este exame, toque no lápis e use <strong>✨ Preencher com a IA</strong>: ela lê o documento primeiro.
        </p>
      )}

      {e.files.length ? (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">{e.files.length === 1 ? "Arquivo" : `Arquivos (${e.files.length})`}</h2>
          <ul className="flex flex-col gap-2" aria-label="Arquivos do exame">
            {e.files.map((f) => (
              <FileCard key={f.path} file={f} onError={setError} />
            ))}
          </ul>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          {error}
        </p>
      ) : null}
      <button type="button" className="rounded-xl border border-zinc-300 px-4 py-3 text-sm font-medium text-red-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-red-300 dark:hover:bg-zinc-900" onClick={() => void remove()}>
        Apagar exame
      </button>
    </div>
  );
}
