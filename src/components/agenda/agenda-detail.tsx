"use client";

import Link from "next/link";
import { VisitSummaryButton } from "@/components/agenda/visit-summary-button";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useConfirm } from "@/components/ui/confirm";
import { PencilIcon } from "@/components/ui/icons";
import { Spinner } from "@/components/ui/spinner";
import { useNow } from "@/hooks/use-now";
import { useScreen } from "@/hooks/use-screen";
import { AnalysisError } from "@/lib/analysis";
import { countdown, KIND_ICON, KIND_LABEL, LIMITS, whenLabel, type Appointment } from "@/lib/appointment";
import { deleteAppointment, generateQuestions, getAppointment, saveQuestions } from "@/lib/appointments";
import { buildTimedIcs, downloadIcs } from "@/lib/ics";
import { UserFacingError } from "@/lib/records";
import { forgetScreen, readScreen, writeScreen } from "@/lib/screen-cache";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const button = "rounded-xl border border-zinc-300 px-4 py-3 text-sm font-medium hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900";
const messageOf = (err: unknown, fallback: string) => (err instanceof UserFacingError || err instanceof AnalysisError ? err.message : fallback);

/** Mantém a lista da agenda igual ao detalhe (tela instantânea). */
function syncList(a: Appointment) {
  const list = readScreen<Appointment[]>("agenda");
  if (list) writeScreen("agenda", list.map((x) => (x.id === a.id ? a : x)));
}

export function AgendaDetail() {
  const id = useSearchParams().get("id") ?? "";
  const valid = UUID_RE.test(id);
  const router = useRouter();
  const now = useNow();
  const confirm = useConfirm();
  const [error, setError] = useState<string | null>(null);
  const screen = useScreen<Appointment | null>(`compromisso:${id}`, () => (valid ? getAppointment(id) : Promise.resolve(null)), {
    seed: valid ? (readScreen<Appointment[]>("agenda")?.find((a) => a.id === id) ?? undefined) : null,
  });

  if (screen.loading) return <Spinner label="Carregando…" />;
  if (screen.data === null) return <p className="text-sm">Compromisso não encontrado.</p>;
  if (!screen.data) return <p role="alert" className="text-sm text-red-700">{screen.error}</p>;
  const a = screen.data;

  async function remove() {
    if (!(await confirm({ title: "Apagar este compromisso?", message: "Os lembretes dele também deixam de chegar.", confirmLabel: "Apagar", tone: "danger", icon: "🗑️" }))) return;
    try {
      await deleteAppointment(a.id);
      forgetScreen(`compromisso:${a.id}`);
      const list = readScreen<Appointment[]>("agenda");
      if (list) writeScreen("agenda", list.filter((x) => x.id !== a.id));
      router.replace("/agenda/");
    } catch (err) {
      setError(messageOf(err, "Não foi possível apagar o compromisso."));
    }
  }

  const update = (next: Appointment) => {
    screen.update(next);
    syncList(next);
  };

  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-start gap-3">
          <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-2xl dark:bg-zinc-800">
            {KIND_ICON[a.kind]}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{KIND_LABEL[a.kind]}</p>
            <h1 className="break-words text-xl font-semibold">{a.title}</h1>
          </div>
          <Link href={`/agenda/editar/?id=${a.id}`} aria-label="Editar compromisso" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-300 dark:border-zinc-700">
            <PencilIcon size={18} />
          </Link>
        </div>
        <dl className="mt-4 flex flex-col gap-2 text-sm">
          <div>
            <dt className="text-xs text-zinc-500">Quando</dt>
            <dd className="font-medium">
              {whenLabel(a.scheduled_at, now)} <span className="font-normal text-zinc-500">({countdown(a.scheduled_at, now)})</span>
            </dd>
          </div>
          {a.location ? (
            <div>
              <dt className="text-xs text-zinc-500">Local</dt>
              <dd className="break-words">{a.location}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-xs text-zinc-500">Lembretes</dt>
            <dd>{a.remind ? "🔔 Na véspera e 2 horas antes" : "Desligados"}</dd>
          </div>
        </dl>
        {a.notes ? (
          <div className="mt-3 rounded-xl bg-amber-50 p-3 text-sm dark:bg-amber-950">
            <p className="text-xs font-semibold text-amber-900 dark:text-amber-200">Preparo e anotações</p>
            <p className="mt-1 whitespace-pre-line break-words">{a.notes}</p>
          </div>
        ) : null}
        {a.record_id ? (
          <Link href={`/registro/?id=${a.record_id}`} className="mt-3 inline-block text-sm font-medium text-teal-800 underline dark:text-teal-200">
            Ver o registro de origem
          </Link>
        ) : null}
        {a.kind === "exam" && Date.parse(a.scheduled_at) <= now ? (
          <Link
            href={`/exames/editar/?compromisso=${a.id}`}
            className="mt-3 flex items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-800"
          >
            <span aria-hidden>📎</span> Guardar o resultado
          </Link>
        ) : null}
      </section>

      <Questions key={a.id} a={a} onSaved={update} />

      {a.kind !== "exam" ? <VisitSummaryButton appointmentId={a.id} /> : null}

      {error ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          {error}
        </p>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          className={button}
          onClick={() =>
            downloadIcs(`compromisso-${a.scheduled_at.slice(0, 10)}.ics`, buildTimedIcs({ uid: a.id, start: a.scheduled_at, title: KIND_LABEL[a.kind], location: a.location }))
          }
        >
          📅 Adicionar ao calendário
        </button>
        <button type="button" className={`${button} text-red-700 dark:text-red-300`} onClick={() => void remove()}>
          Apagar
        </button>
      </div>
    </div>
  );
}

/** Perguntas para levar ao médico: escritas pela pessoa ou montadas pela IA (editáveis). */
function Questions({ a, onSaved }: { a: Appointment; onSaved: (a: Appointment) => void }) {
  const [text, setText] = useState(a.questions ?? "");
  const [state, setState] = useState<"idle" | "saving" | "thinking">("idle");
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const confirm = useConfirm();
  const dirty = text.trim() !== (a.questions ?? "").trim();

  async function save(value = text) {
    setState("saving");
    setNotice(null);
    try {
      await saveQuestions(a.id, value);
      onSaved({ ...a, questions: value.trim() || null });
      setNotice({ tone: "ok", text: "Perguntas salvas ✓" });
    } catch (err) {
      setNotice({ tone: "error", text: messageOf(err, "Não foi possível salvar.") });
    }
    setState("idle");
  }

  async function generate() {
    if (text.trim() && !(await confirm({ title: "Trocar pelas perguntas da IA?", message: "O texto atual será substituído.", confirmLabel: "Trocar", icon: "✨" }))) return;
    setState("thinking");
    setNotice(null);
    try {
      const answer = await generateQuestions(a);
      setText(answer);
      setState("idle");
      await save(answer);
    } catch (err) {
      setNotice({ tone: "error", text: messageOf(err, "A IA não conseguiu responder. Tente de novo.") });
      setState("idle");
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <h2 className="font-semibold">Perguntas para levar</h2>
      {state === "thinking" ? (
        <div className="flex items-center gap-3 py-4">
          <Spinner />
          <p className="text-sm">A IA está lendo seus registros, remédios e pressão…</p>
        </div>
      ) : (
        <textarea
          id="appt-questions"
          rows={Math.min(12, Math.max(4, text.split("\n").length + 1))}
          maxLength={LIMITS.questions}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setNotice(null);
          }}
          placeholder={"- O que pode estar causando a dor de cabeça?\n- Preciso mudar a dose do remédio?"}
          className="w-full resize-y rounded-xl border border-zinc-300 bg-white px-3 py-3 text-base leading-relaxed outline-none focus:border-teal-600 dark:border-zinc-700 dark:bg-zinc-950"
        />
      )}
      {notice ? (
        <p role={notice.tone === "error" ? "alert" : "status"} className={`whitespace-pre-line break-words text-sm ${notice.tone === "error" ? "rounded-xl bg-red-50 p-3 text-red-800 dark:bg-red-950 dark:text-red-200" : "text-teal-800 dark:text-teal-200"}`}>
          {notice.text}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={state !== "idle"}
          onClick={() => void generate()}
          className="flex-1 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm font-semibold text-teal-800 disabled:opacity-50 dark:border-teal-900 dark:bg-teal-950 dark:text-teal-200"
        >
          ✨ {text.trim() ? "Refazer com a IA" : "Montar com a IA"}
        </button>
        {dirty ? (
          <button type="button" disabled={state !== "idle"} onClick={() => void save()} className="flex-1 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">
            {state === "saving" ? "Salvando…" : "Salvar perguntas"}
          </button>
        ) : null}
      </div>
      <p className="text-[11px] text-zinc-500">
        A IA usa seus registros dos últimos 90 dias e seus remédios e pressão do último mês (enviados ao Google Gemini ou, se ele falhar, ao Groq). Gasta 1 do limite
        diário de IA. Pode conter erros.
      </p>
    </section>
  );
}
