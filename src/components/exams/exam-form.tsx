"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Markdown } from "@/components/ui/markdown";
import { Sheet } from "@/components/ui/sheet";
import { Spinner } from "@/components/ui/spinner";
import { useScreen } from "@/hooks/use-screen";
import { dayOf, type Appointment } from "@/lib/appointment";
import { getAppointment } from "@/lib/appointments";
import {
  applyReading,
  cleanFileName,
  EXAM_ACCEPT,
  EXAM_KIND_HINT,
  EXAM_KIND_ICON,
  EXAM_KIND_LABEL,
  EXAM_KIND_ORDER,
  EXAM_LIMITS,
  examMime,
  isImage,
  sizeLabel,
  validateExam,
  type Exam,
  type ExamErrors,
  type ExamFile,
  type ExamFormValues,
} from "@/lib/exam";
import { MAX_PASTED_TEXT, readExamWithAi } from "@/lib/exam-ai";
import { getExam, listItem, saveExam } from "@/lib/exams";
import { useLeaveGuard } from "@/lib/leave-guard";
import { UserFacingError } from "@/lib/records";
import { readScreen, writeScreen } from "@/lib/screen-cache";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const input =
  "w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-base outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 dark:border-zinc-700 dark:bg-zinc-900";
const pick =
  "flex flex-1 flex-col items-center justify-center gap-1 rounded-xl border border-teal-600 bg-white px-2 py-2.5 text-sm font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-60 dark:bg-zinc-950 dark:text-teal-200 dark:hover:bg-teal-950";

const today = () => dayOf(Date.now());

function blank(): ExamFormValues {
  return { kind: "lab", title: "", date: today(), place: "", notes: "", summary: "" };
}

function toValues(e: Exam): ExamFormValues {
  return {
    kind: e.kind,
    title: e.title,
    date: e.exam_date,
    place: e.place ?? "",
    notes: e.notes ?? "",
    summary: e.ai_summary ?? "",
    // Sem o texto carregado (veio da lista guardada): undefined = não mexe no que está salvo.
    markdown: e.content_md === undefined ? undefined : (e.content_md ?? ""),
  };
}

/** "Guardar o resultado" de um exame da Agenda: nome, dia (se já passou) e local. */
function fromAppointment(a: Pick<Appointment, "title" | "scheduled_at" | "location">): ExamFormValues {
  const day = dayOf(a.scheduled_at);
  return { ...blank(), title: a.title.slice(0, EXAM_LIMITS.title), date: day <= today() ? day : today(), place: a.location ?? "" };
}

function Row({ icon, name, detail, onRemove, label }: { icon: string; name: string; detail: string; onRemove: () => void; label: string }) {
  return (
    <li className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900">
      <span aria-hidden className="text-xl">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{name}</span>
        <span className="block text-xs text-zinc-500">{detail}</span>
      </span>
      <button type="button" aria-label={label} onClick={onRemove} className="shrink-0 rounded-lg px-2 py-1 text-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">
        ×
      </button>
    </li>
  );
}

function Form({ exam, initial }: { exam?: Exam; initial: ExamFormValues }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [keep, setKeep] = useState<ExamFile[]>(exam?.files ?? []);
  const [add, setAdd] = useState<File[]>([]);
  const [errors, setErrors] = useState<ExamErrors>({});
  const [progress, setProgress] = useState<{ sent: number; total: number } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const chooser = useRef<HTMLInputElement>(null);
  const [ai, setAi] = useState<{ state: "idle" | "reading" | "done" | "error"; message?: string }>({ state: "idle" });
  // A transcrição em texto chega depois da ficha; dá para conferir e salvar enquanto isso.
  const [text, setText] = useState<"idle" | "reading" | "error">("idle");
  const textRun = useRef<Promise<string | null> | null>(null);
  const runId = useRef(0);
  const [waitingText, setWaitingText] = useState(false);
  const busy = progress !== null || ai.state === "reading" || waitingText;
  // Resultado colado como texto (do app do laboratório, e-mail, WhatsApp): vai à IA como os arquivos.
  const [pasted, setPasted] = useState("");
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteDraft, setPasteDraft] = useState("");
  const changed =
    JSON.stringify(values) !== JSON.stringify(initial) || add.length > 0 || keep.length !== (exam?.files.length ?? 0) || pasted !== "";
  useLeaveGuard(changed && !busy ? "O exame ainda não foi salvo." : null);
  const set = <K extends keyof ExamFormValues>(key: K, value: ExamFormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  function onFiles(e: ChangeEvent<HTMLInputElement>) {
    const chosen = Array.from(e.target.files ?? []);
    e.target.value = "";
    const refused = chosen.filter((f) => !examMime(f));
    const ok = chosen.filter((f) => examMime(f));
    const nextAdd = [...add, ...ok];
    setAdd(nextAdd);
    setErrors((er) => ({ ...er, files: refused.length ? `Só PDF ou foto: ${refused.map((f) => `"${cleanFileName(f.name)}"`).join(", ")} ficou de fora.` : undefined }));
    // Nome do exame sugerido pelo primeiro arquivo, se ainda vazio (ex.: "hemograma.pdf" → "hemograma").
    if (!values.title.trim() && ok[0] && examMime(ok[0]) === "application/pdf") {
      set("title", cleanFileName(ok[0].name).replace(/\.[^.]*$/, "").replace(/[_-]+/g, " ").trim().slice(0, EXAM_LIMITS.title));
    }
    // Documento escolhido: a IA já lê e preenche tudo (tipo, nome, data, local, resumo e texto).
    // Foto da câmera não: o exame pode ter várias páginas, e a pessoa toca em "Preencher com a IA" depois da última.
    if (ok.length && e.target === chooser.current) void fillWithAi(nextAdd);
  }

  function openPaste() {
    setPasteDraft(pasted);
    setPasteOpen(true);
  }

  function confirmPaste() {
    const t = pasteDraft.trim().slice(0, MAX_PASTED_TEXT);
    setPasteOpen(false);
    if (!t) return;
    setPasted(t);
    // Sem texto ainda, o colado já vale como o "exame em texto" (dá para salvar mesmo se a IA falhar).
    setValues((v) => (v.markdown?.trim() && v.markdown !== pasted ? v : { ...v, markdown: t }));
    setErrors((er) => ({ ...er, files: undefined }));
    void fillWithAi(add, t);
  }

  function removePasted() {
    setValues((v) => (v.markdown === pasted ? { ...v, markdown: "" } : v));
    setPasted("");
  }

  async function fillWithAi(files: File[] = add, text: string = pasted) {
    const id = ++runId.current;
    setAi({ state: "reading" });
    setText("idle");
    textRun.current = null;
    try {
      const run = await readExamWithAi({ keep, add: files, text });
      if (id !== runId.current) return;
      // Texto: só entra depois da ficha (se a ficha falhar, ele é ignorado).
      const texto = run.texto.then(async (md) => {
        await run.ficha;
        return md;
      });
      textRun.current = texto;
      setText("reading");
      texto.then(
        (md) => {
          if (id !== runId.current) return;
          textRun.current = null;
          if (md) setValues((v) => ({ ...v, markdown: md.slice(0, EXAM_LIMITS.markdown) }));
          setText(md ? "idle" : "error");
        },
        () => {
          if (id !== runId.current) return;
          textRun.current = null;
          setText("error");
        },
      );
      const reading = await run.ficha;
      if (id !== runId.current) return;
      setValues((v) => ({ ...applyReading(v, reading, today()), markdown: v.markdown }));
      setErrors((er) => ({ ...er, title: undefined, date: undefined }));
      setAi({
        state: "done",
        message: `A IA preencheu os campos. Confira antes de salvar.${run.skipped ? ` ${run.skipped === 1 ? "Uma foto não abriu" : `${run.skipped} fotos não abriram`} neste aparelho e ficou de fora da leitura.` : ""}`,
      });
    } catch (err) {
      if (id !== runId.current) return;
      runId.current++;
      textRun.current = null;
      setText("idle");
      setAi({ state: "error", message: err instanceof UserFacingError ? err.message : "A IA não conseguiu ler o exame. Tente de novo." });
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    let current = values;
    // Ainda transcrevendo: espera o texto para salvar junto (sem ele, salva o resto).
    if (textRun.current) {
      setWaitingText(true);
      const md = await textRun.current.catch(() => null);
      setWaitingText(false);
      if (md) current = { ...current, markdown: md.slice(0, EXAM_LIMITS.markdown) };
    }
    const result = validateExam(current, keep.length + add.length, today());
    if ("errors" in result) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setSaveError(null);
    setProgress({ sent: 0, total: add.length });
    try {
      const saved = await saveExam({
        id: exam?.id,
        input: result.value,
        keep,
        previous: exam?.files ?? [],
        add,
        onProgress: (sent, total) => setProgress({ sent, total }),
      });
      // Lista e detalhe já com o novo (tela instantânea).
      const list = readScreen<Exam[]>("exames") ?? [];
      writeScreen("exames", [listItem(saved), ...list.filter((x) => x.id !== saved.id)]);
      writeScreen(`exame:${saved.id}`, saved);
      router.replace(`/exames/detalhe/?id=${saved.id}`);
    } catch (err) {
      setSaveError(err instanceof UserFacingError ? err.message : "Erro inesperado.");
      setProgress(null);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Resultado (PDF, fotos das páginas ou texto)</span>
        <div className="flex gap-2">
          <button type="button" className={pick} disabled={busy} onClick={() => camera.current?.click()}>
            <span aria-hidden>📷</span> Tirar foto
          </button>
          <button type="button" className={pick} disabled={busy} onClick={() => chooser.current?.click()}>
            <span aria-hidden>📎</span> Escolher arquivo
          </button>
          <button type="button" className={pick} disabled={busy} onClick={openPaste}>
            <span aria-hidden>📋</span> Colar texto
          </button>
        </div>
        <input ref={camera} id="exam-camera" type="file" accept="image/*" capture="environment" className="hidden" onChange={onFiles} />
        <input ref={chooser} id="exam-files" type="file" accept={EXAM_ACCEPT} multiple className="hidden" onChange={onFiles} />
        {keep.length + add.length || pasted ? (
          <ul className="flex flex-col gap-2" aria-label="Arquivos escolhidos">
            {keep.map((f) => (
              <Row
                key={f.path}
                icon={isImage(f.mime) ? "🖼️" : "📄"}
                name={f.name}
                detail={`Já guardado · ${sizeLabel(f.size)}`}
                label={`Tirar ${f.name}`}
                onRemove={() => setKeep((l) => l.filter((x) => x.path !== f.path))}
              />
            ))}
            {add.map((f, i) => (
              <Row
                key={`${i}-${f.name}-${f.size}`}
                icon={examMime(f) === "application/pdf" ? "📄" : "🖼️"}
                name={cleanFileName(f.name)}
                detail={`Novo · ${sizeLabel(f.size)}`}
                label={`Tirar ${cleanFileName(f.name)}`}
                onRemove={() => setAdd((l) => l.filter((_, j) => j !== i))}
              />
            ))}
            {pasted ? (
              <Row icon="📋" name="Texto colado" detail={`${pasted.length.toLocaleString("pt-BR")} letras`} label="Tirar o texto colado" onRemove={removePasted} />
            ) : null}
          </ul>
        ) : (
          <p className="text-xs text-zinc-500">Resultado em papel com várias páginas: tire uma foto de cada página. Recebeu o resultado em texto (app do laboratório, e-mail, WhatsApp)? Use Colar texto.</p>
        )}
        {errors.files ? <span role="alert" className="text-xs text-red-700 dark:text-red-400">{errors.files}</span> : null}
        {keep.length + add.length || pasted ? (
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void fillWithAi()}
              className="flex items-center justify-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 py-3 text-sm font-semibold text-teal-900 hover:bg-teal-100 disabled:opacity-60 dark:border-teal-900 dark:bg-teal-950 dark:text-teal-100"
            >
              <span aria-hidden>✨</span> {ai.state === "reading" ? "Lendo o exame… (pode levar até 1 minuto)" : "Preencher com a IA"}
            </button>
            {ai.state === "done" ? (
              <p role="status" className="text-xs text-teal-800 dark:text-teal-300">
                {ai.message}
                {text === "reading"
                  ? " Transcrevendo o exame em texto… você já pode conferir e salvar."
                  : text === "error"
                    ? " Não deu para transcrever o exame em texto agora; toque em Preencher com a IA para tentar de novo."
                    : values.markdown
                      ? " O exame em texto está pronto."
                      : ""}
              </p>
            ) : ai.state === "error" ? (
              <p role="alert" className="text-xs text-red-700 dark:text-red-400">
                {ai.message}
              </p>
            ) : (
              <p className="text-[11px] text-zinc-500">
                Ao escolher um documento, a IA já lê e preenche tipo, nome, data e local, resume o resultado e transcreve o exame em texto. Fotos: toque aqui depois da última página. Os arquivos vão para a IA
                (Gemini; Groq se forem fotos) e não ficam guardados lá.
              </p>
            )}
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Tipo</span>
        <div role="radiogroup" aria-label="Tipo" className="grid grid-cols-2 gap-2">
          {EXAM_KIND_ORDER.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={values.kind === k}
              onClick={() => set("kind", k)}
              className={`rounded-xl px-3 py-2 text-left ${values.kind === k ? "bg-teal-700 text-white" : "border border-zinc-300 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"}`}
            >
              <span className="block text-sm font-semibold">
                <span aria-hidden>{EXAM_KIND_ICON[k]}</span> {EXAM_KIND_LABEL[k]}
              </span>
              <span className={`block text-[11px] ${values.kind === k ? "text-teal-50" : "text-zinc-500"}`}>{EXAM_KIND_HINT[k]}</span>
            </button>
          ))}
        </div>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold">Nome do exame</span>
        <input
          id="exam-title"
          className={input}
          maxLength={EXAM_LIMITS.title}
          placeholder="Ex.: Hemograma, Ultrassom do abdome"
          value={values.title}
          onChange={(e) => set("title", e.target.value)}
          aria-invalid={Boolean(errors.title)}
        />
        {errors.title ? <span role="alert" className="text-xs text-red-700 dark:text-red-400">{errors.title}</span> : null}
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold">Data do exame</span>
        <input id="exam-date" type="date" className={input} max={today()} value={values.date} onChange={(e) => set("date", e.target.value)} aria-invalid={Boolean(errors.date)} />
        {errors.date ? <span role="alert" className="text-xs text-red-700 dark:text-red-400">{errors.date}</span> : null}
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold">Laboratório ou clínica (opcional)</span>
        <input id="exam-place" className={input} maxLength={EXAM_LIMITS.place} placeholder="Ex.: Laboratório Central" value={values.place} onChange={(e) => set("place", e.target.value)} />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold">Anotações (opcional)</span>
        <textarea
          id="exam-notes"
          rows={3}
          className={`${input} resize-y`}
          maxLength={EXAM_LIMITS.notes}
          placeholder="Ex.: pedido pela Dra. Ana; colesterol um pouco alto"
          value={values.notes}
          onChange={(e) => set("notes", e.target.value)}
        />
      </label>

      {values.summary || values.markdown || text === "reading" ? (
        <section aria-label="Lido pela IA" className="flex flex-col gap-2 rounded-2xl border border-teal-200 bg-teal-50/60 p-4 dark:border-teal-900 dark:bg-teal-950/40">
          <div className="flex items-center gap-2">
            <h2 className="flex-1 text-sm font-semibold">✨ Lido pela IA</h2>
            <button
              type="button"
              className="rounded-lg px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-white dark:text-zinc-300 dark:hover:bg-zinc-900"
              onClick={() => setValues((v) => ({ ...v, summary: "", markdown: "" }))}
            >
              Descartar
            </button>
          </div>
          {values.summary ? <p className="whitespace-pre-line break-words text-sm">{values.summary}</p> : null}
          {text === "reading" ? (
            <p className="text-xs text-teal-800 dark:text-teal-300">
              <span aria-hidden>⏳</span> Transcrevendo o exame em texto…
            </p>
          ) : values.markdown ? (
            <details className="rounded-xl bg-white p-3 dark:bg-zinc-900">
              <summary className="cursor-pointer text-sm font-semibold text-teal-800 dark:text-teal-200">Ver o exame em texto</summary>
              <div className="mt-3">
                <Markdown source={values.markdown} />
              </div>
            </details>
          ) : null}
          <p className="text-[11px] text-zinc-500">Feito pela IA a partir do documento: pode ter erros. O original continua nos arquivos.</p>
        </section>
      ) : null}

      {saveError ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          {saveError}
        </p>
      ) : null}
      <div>
        <button type="submit" disabled={busy} className="w-full rounded-2xl bg-teal-700 px-4 py-3.5 text-lg font-semibold text-white hover:bg-teal-800 disabled:opacity-60">
          {waitingText ? "Terminando de transcrever o exame…" : !progress ? "Salvar" : progress.sent < progress.total ? `Enviando ${progress.sent + 1} de ${progress.total}…` : "Salvando…"}
        </button>
        <p className="mt-2 text-center text-[11px] text-zinc-500">Os arquivos ficam guardados só para você. Fotos grandes são reduzidas, sem perder a leitura.</p>
      </div>
      <Sheet open={pasteOpen} onClose={() => setPasteOpen(false)} title="Colar o resultado">
        <div className="flex flex-col gap-3">
          <label htmlFor="exam-paste" className="text-sm text-zinc-600 dark:text-zinc-300">
            Cole aqui o texto do resultado (toque e segure no campo → Colar). A IA lê e preenche os campos.
          </label>
          <textarea
            id="exam-paste"
            rows={10}
            className={`${input} resize-y`}
            maxLength={MAX_PASTED_TEXT}
            placeholder={"Ex.: Glicose: 112 mg/dL (ref. 70 a 99)\nColesterol total: 180 mg/dL"}
            value={pasteDraft}
            onChange={(e) => setPasteDraft(e.target.value)}
          />
          <button
            type="button"
            disabled={!pasteDraft.trim()}
            onClick={confirmPaste}
            className="w-full rounded-2xl bg-teal-700 px-4 py-3.5 text-base font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
          >
            ✨ Ler com a IA
          </button>
          <p className="text-[11px] text-zinc-500">O texto vai para a IA (Gemini; Groq de reserva) só para ler e não fica guardado lá.</p>
        </div>
      </Sheet>
    </form>
  );
}

export function ExamFormPage() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const editing = UUID_RE.test(id);
  const compromisso = params.get("compromisso") ?? "";
  const fromAppt = !editing && UUID_RE.test(compromisso) ? compromisso : null;

  // Tela instantânea (formulário): o guardado aparece na hora; o Form guarda o que a pessoa escolhe.
  const screen = useScreen<Exam | null>(`exame:${id}`, () => (editing ? getExam(id) : Promise.resolve(null)), {
    guard: true,
    store: editing,
    seed: editing ? (readScreen<Exam[]>("exames")?.find((e) => e.id === id) ?? readScreen<Exam>(`exame:${id}`)) : null,
  });
  const apptScreen = useScreen<Appointment | null>(`exame-de-compromisso:${fromAppt ?? "-"}`, async () => (fromAppt ? getAppointment(fromAppt) : null), {
    store: false,
    seed: fromAppt ? (readScreen<Appointment[]>("agenda")?.find((a) => a.id === fromAppt) ?? readScreen<Appointment>(`compromisso:${fromAppt}`) ?? undefined) : null,
  });

  if (!editing) {
    if (fromAppt && apptScreen.loading) return <Spinner label="Carregando…" />;
    const appt = fromAppt ? apptScreen.data : null;
    return (
      <>
        <h1 className="mb-4 text-2xl font-semibold tracking-tight">Guardar exame</h1>
        <Form key={appt ? "appt" : "new"} initial={appt ? fromAppointment(appt) : blank()} />
      </>
    );
  }
  if (screen.loading) return <Spinner label="Carregando…" />;
  if (screen.data === null) return <p className="text-sm">Exame não encontrado.</p>;
  if (!screen.data) return <p role="alert" className="text-sm text-red-700">{screen.error}</p>;
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Editar exame</h1>
      <Form key={id} exam={screen.data} initial={toValues(screen.data)} />
    </>
  );
}
