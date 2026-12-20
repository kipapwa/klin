"use client";

import { useState } from "react";
import { Spinner } from "@/components/ui/spinner";
import { useNow } from "@/hooks/use-now";
import { useScreen } from "@/hooks/use-screen";
import { splitAgenda } from "@/lib/appointment";
import { listAppointments } from "@/lib/appointments";
import { AgendaCalendar } from "./agenda-calendar";
import { AgendaItem } from "./agenda-item";

/** Aba Agenda: calendário do mês, próximos compromissos (mais perto primeiro) e os que já passaram. */
export function AgendaList() {
  const now = useNow();
  const screen = useScreen("agenda", listAppointments);
  const [showPast, setShowPast] = useState(false);

  if (screen.loading || !now) return <Spinner label="Carregando a agenda…" />;
  if (!screen.data) return <p role="alert" className="text-sm text-red-700">{screen.error}</p>;

  const { upcoming, past } = splitAgenda(screen.data, now);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Sua agenda</h1>
      <AgendaCalendar list={screen.data} now={now} />
      {upcoming.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 p-5 text-center text-sm text-zinc-500 dark:border-zinc-700">
          <p className="text-3xl" aria-hidden>
            🗓️
          </p>
          <p className="mt-2">Nenhuma consulta ou exame marcado.</p>
          <p>Toque num dia do calendário ou no + para anotar. O Klin avisa na véspera e 2 horas antes.</p>
        </div>
      ) : (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-zinc-600 dark:text-zinc-300">Próximos</h2>
          <ul className="flex flex-col gap-2" aria-label="Próximos compromissos">
            {upcoming.map((a) => (
              <AgendaItem key={a.id} a={a} now={now} />
            ))}
          </ul>
        </section>
      )}
      {past.length ? (
        <section className="flex flex-col gap-2">
          <button
            type="button"
            aria-expanded={showPast}
            onClick={() => setShowPast((v) => !v)}
            className="self-start rounded-full border border-zinc-300 px-3 py-1.5 text-sm font-medium dark:border-zinc-700"
          >
            {showPast ? "Esconder os que já passaram" : `Já passaram (${past.length})`}
          </button>
          {showPast ? (
            <ul className="flex flex-col gap-2" aria-label="Compromissos que já passaram">
              {past.map((a) => (
                <AgendaItem key={a.id} a={a} now={now} past />
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
