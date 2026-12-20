"use client";

import Link from "next/link";
import { countdown, KIND_ICON, KIND_LABEL, whenLabel, type Appointment } from "@/lib/appointment";

/** Cartão de um compromisso (lista e dia escolhido no calendário). */
export function AgendaItem({ a, now, past = false }: { a: Appointment; now: number; past?: boolean }) {
  const soon = !past && Date.parse(a.scheduled_at) - now < 24 * 3_600_000;
  return (
    <li>
      <Link
        href={`/agenda/detalhe/?id=${a.id}`}
        className={`flex items-center gap-3 rounded-2xl border bg-white px-4 py-3 shadow-sm transition hover:bg-zinc-50 dark:bg-zinc-900 dark:hover:bg-zinc-800 ${soon ? "border-teal-500 dark:border-teal-700" : "border-zinc-200 dark:border-zinc-800"} ${past ? "opacity-75" : ""}`}
      >
        <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-xl dark:bg-zinc-800">
          {KIND_ICON[a.kind]}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-zinc-500">
            {KIND_LABEL[a.kind]} · {whenLabel(a.scheduled_at, now)}
          </span>
          <span className="block truncate font-semibold">{a.title}</span>
          {a.location ? <span className="block truncate text-sm text-zinc-600 dark:text-zinc-400">{a.location}</span> : null}
        </span>
        {!past ? (
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${soon ? "bg-teal-100 text-teal-900 dark:bg-teal-900 dark:text-teal-100" : "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"}`}>
            {countdown(a.scheduled_at, now)}
          </span>
        ) : null}
      </Link>
    </li>
  );
}
