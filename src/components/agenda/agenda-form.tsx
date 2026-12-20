"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { TimeField } from "@/components/ui/time-field";
import { useScreen } from "@/hooks/use-screen";
import { isDayKey, KIND_ICON, KIND_LABEL, KIND_ORDER, LIMITS, validateAppointment, type Appointment, type AppointmentErrors, type AppointmentFormValues } from "@/lib/appointment";
import { getAppointment, saveAppointment } from "@/lib/appointments";
import { useLeaveGuard } from "@/lib/leave-guard";
import { toLocalInputs } from "@/lib/record-edit";
import { UserFacingError, getRecord } from "@/lib/records";
import { readScreen, writeScreen } from "@/lib/screen-cache";
import type { MedicalRecord } from "@/lib/types";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const input =
  "w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-base outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 dark:border-zinc-700 dark:bg-zinc-900";

/** Amanhã às 09:00 (sugestão para compromisso novo). */
function tomorrowAtNine() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(9, 0, 0, 0);
  return toLocalInputs(d.toISOString());
}

function blank(): AppointmentFormValues {
  return { kind: "consultation", title: "", ...tomorrowAtNine(), location: "", notes: "", remind: true };
}

function toValues(a: Appointment): AppointmentFormValues {
  return { kind: a.kind, title: a.title, ...toLocalInputs(a.scheduled_at), location: a.location ?? "", notes: a.notes ?? "", remind: a.remind };
}

/** "Agendar retorno" a partir de um registro: dia do retorno sugerido pela IA, 09:00. */
function fromRecord(r: Pick<MedicalRecord, "title" | "follow_up_date">): AppointmentFormValues {
  return {
    ...blank(),
    kind: "follow_up",
    title: `Retorno${r.title ? `: ${r.title}` : ""}`.slice(0, LIMITS.title),
    ...(r.follow_up_date ? { date: r.follow_up_date, time: "09:00" } : {}),
  };
}

function Form({ id, initial, recordId }: { id?: string; initial: AppointmentFormValues; recordId: string | null }) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<AppointmentErrors>({});
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const changed = JSON.stringify(values) !== JSON.stringify(initial);
  useLeaveGuard(changed && !busy ? "O compromisso ainda não foi salvo." : null);
  const set = <K extends keyof AppointmentFormValues>(key: K, value: AppointmentFormValues[K]) => setValues((v) => ({ ...v, [key]: value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const result = validateAppointment(values, Date.now());
    if ("errors" in result) {
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    setSaveError(null);
    try {
      const saved = await saveAppointment(id ? result.value : { ...result.value, record_id: recordId }, id);
      // Lista e detalhe já com o novo (tela instantânea).
      const list = readScreen<Appointment[]>("agenda") ?? [];
      writeScreen("agenda", [...list.filter((a) => a.id !== saved.id), saved]);
      writeScreen(`compromisso:${saved.id}`, saved);
      router.replace(`/agenda/detalhe/?id=${saved.id}`);
    } catch (err) {
      setSaveError(err instanceof UserFacingError ? err.message : "Erro inesperado.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Tipo</span>
        <div role="radiogroup" aria-label="Tipo" className="flex flex-wrap gap-2">
          {KIND_ORDER.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={values.kind === k}
              onClick={() => set("kind", k)}
              className={`rounded-full px-4 py-2 text-sm font-medium ${values.kind === k ? "bg-teal-700 text-white" : "border border-zinc-300 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"}`}
            >
              <span aria-hidden>{KIND_ICON[k]}</span> {KIND_LABEL[k]}
            </button>
          ))}
        </div>
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold">Com quem ou o quê</span>
        <input
          id="appt-title"
          className={input}
          maxLength={LIMITS.title}
          placeholder="Ex.: Cardiologista Dra. Ana, Exame de sangue"
          value={values.title}
          onChange={(e) => set("title", e.target.value)}
          aria-invalid={Boolean(errors.title)}
        />
        {errors.title ? <span role="alert" className="text-xs text-red-700 dark:text-red-400">{errors.title}</span> : null}
      </label>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">Dia e horário</span>
        <div className="grid grid-cols-[3fr_2fr] gap-2">
          <label className="flex flex-col">
            <span className="sr-only">Dia</span>
            <input id="appt-date" type="date" className={input} value={values.date} onChange={(e) => set("date", e.target.value)} />
          </label>
          <TimeField id="appt-time" label="Horário do compromisso" className="py-3" value={values.time} onChange={(t) => set("time", t)} />
        </div>
        {errors.when ? <span role="alert" className="text-xs text-red-700 dark:text-red-400">{errors.when}</span> : null}
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold">Local (opcional)</span>
        <input id="appt-location" className={input} maxLength={LIMITS.location} placeholder="Ex.: Hospital São Lucas, sala 12" value={values.location} onChange={(e) => set("location", e.target.value)} />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-sm font-semibold">Preparo e anotações (opcional)</span>
        <textarea
          id="appt-notes"
          rows={3}
          className={`${input} resize-y`}
          maxLength={LIMITS.notes}
          placeholder="Ex.: jejum de 8 horas, levar os exames anteriores e a carteirinha"
          value={values.notes}
          onChange={(e) => set("notes", e.target.value)}
        />
      </label>

      <div className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div>
          <p className="font-medium">Lembrar</p>
          <p className="text-sm text-zinc-500">Na véspera e 2 horas antes</p>
        </div>
        <Switch checked={values.remind} onChange={(v) => set("remind", v)} label="Lembrar na véspera e 2 horas antes" />
      </div>

      {saveError ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
          {saveError}
        </p>
      ) : null}
      <div>
        <button type="submit" disabled={busy} className="w-full rounded-2xl bg-teal-700 px-4 py-3.5 text-lg font-semibold text-white hover:bg-teal-800 disabled:opacity-60">
          {busy ? "Salvando…" : "Salvar"}
        </button>
      </div>
    </form>
  );
}

export function AgendaFormPage() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const registro = params.get("registro") ?? "";
  const editing = UUID_RE.test(id);
  const fromRecordId = !editing && UUID_RE.test(registro) ? registro : null;
  // Dia tocado no calendário (só a data vai na URL).
  const dia = params.get("dia") ?? "";
  const pickedDay = !editing && !fromRecordId && isDayKey(dia) ? dia : null;

  // Tela instantânea (formulário): o guardado aparece na hora; o Form guarda o que a pessoa digita.
  const screen = useScreen<Appointment | null>(`compromisso:${id}`, () => (editing ? getAppointment(id) : Promise.resolve(null)), {
    guard: true,
    store: editing,
    seed: editing ? (readScreen<Appointment[]>("agenda")?.find((a) => a.id === id) ?? readScreen<Appointment>(`compromisso:${id}`)) : null,
  });
  const recordScreen = useScreen<Pick<MedicalRecord, "title" | "follow_up_date"> | null>(
    `registro-retorno:${fromRecordId ?? "-"}`,
    async () => (fromRecordId ? ((await getRecord(fromRecordId))?.record ?? null) : null),
    { store: false, seed: fromRecordId ? (readScreen<{ record: MedicalRecord }>(`registro:${fromRecordId}`)?.record ?? undefined) : null },
  );

  if (!editing) {
    if (fromRecordId && recordScreen.loading) return <Spinner label="Carregando…" />;
    const rec = fromRecordId ? recordScreen.data : null;
    return (
      <>
        <h1 className="mb-4 text-2xl font-semibold tracking-tight">{rec ? "Agendar retorno" : "Novo compromisso"}</h1>
        <Form
          key={rec ? "rec" : (pickedDay ?? "new")}
          initial={rec ? fromRecord(rec) : pickedDay ? { ...blank(), date: pickedDay, time: "09:00" } : blank()}
          recordId={rec ? fromRecordId : null}
        />
      </>
    );
  }
  if (screen.loading) return <Spinner label="Carregando…" />;
  if (screen.data === null) return <p className="text-sm">Compromisso não encontrado.</p>;
  if (!screen.data) return <p role="alert" className="text-sm text-red-700">{screen.error}</p>;
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Editar compromisso</h1>
      <Form key={id} id={id} initial={toValues(screen.data)} recordId={null} />
    </>
  );
}
