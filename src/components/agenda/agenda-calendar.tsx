"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { byDay, dayOf, dayTitle, monthGrid, monthOf, monthTitle, type Appointment } from "@/lib/appointment";
import { AgendaItem } from "./agenda-item";

const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];
const arrow =
  "flex h-10 w-10 items-center justify-center rounded-xl text-xl text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800";

/**
 * Calendário do mês: um ponto por compromisso em cada dia. Tocar num dia mostra
 * os compromissos dele embaixo e o atalho para marcar um novo naquele dia.
 * Troca de mês pelas setas ou arrastando para o lado. O mês e o dia ficam só no
 * estado da tela (voltar para a aba abre de novo em hoje).
 */
export function AgendaCalendar({ list, now }: { list: Appointment[]; now: number }) {
  const today = dayOf(now);
  const [offset, setOffset] = useState(0); // meses a partir do mês de hoje
  const [picked, setPicked] = useState<string | null>(null); // null = hoje
  const selected = picked ?? today;
  const { year, month } = monthOf(today, offset);
  const weeks = useMemo(() => monthGrid(year, month), [year, month]);
  const days = useMemo(() => byDay(list), [list]);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const go = (delta: number) => setOffset((o) => o + delta);
  const pick = (day: string, inMonth: boolean) => {
    setPicked(day);
    if (!inMonth) go(day < `${year}-${String(month + 1).padStart(2, "0")}-01` ? -1 : 1);
  };
  const backToToday = () => {
    setOffset(0);
    setPicked(null);
  };

  const ofSelected = days.get(selected) ?? [];
  const selectedInView = monthOf(selected).year === year && monthOf(selected).month === month;

  return (
    <section aria-label="Calendário" className="flex flex-col gap-3">
      <div
        className="rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
        onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
        onTouchEnd={(e) => {
          const start = touch.current;
          touch.current = null;
          if (!start) return;
          const dx = e.changedTouches[0].clientX - start.x;
          const dy = e.changedTouches[0].clientY - start.y;
          if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) go(dx < 0 ? 1 : -1);
        }}
      >
        <div className="mb-2 flex items-center gap-1">
          <button type="button" className={arrow} aria-label="Mês anterior" onClick={() => go(-1)}>
            ‹
          </button>
          <h2 className="flex-1 text-center font-semibold first-letter:uppercase" aria-live="polite" id="agenda-mes">
            {monthTitle(year, month)}
          </h2>
          <button type="button" className={arrow} aria-label="Próximo mês" onClick={() => go(1)}>
            ›
          </button>
        </div>
        <div className="grid grid-cols-7 text-center text-xs font-medium text-zinc-500" aria-hidden>
          {WEEKDAYS.map((w, i) => (
            <span key={i} className="py-1">
              {w}
            </span>
          ))}
        </div>
        <div role="group" aria-labelledby="agenda-mes" className="grid grid-cols-7 gap-y-1">
          {weeks.flat().map((c) => {
            const items = days.get(c.day) ?? [];
            const isToday = c.day === today;
            const isSelected = c.day === selected;
            const past = c.day < today;
            const label = `${dayTitle(c.day)}${isToday ? ", hoje" : ""}${items.length ? `, ${items.length} ${items.length === 1 ? "compromisso" : "compromissos"}` : ""}`;
            return (
              <button
                key={c.day}
                type="button"
                data-day={c.day}
                aria-label={label}
                aria-pressed={isSelected}
                onClick={() => pick(c.day, c.inMonth)}
                className={`mx-auto flex h-11 w-11 flex-col items-center justify-center rounded-full text-sm ${
                  isSelected
                    ? "bg-teal-700 font-semibold text-white"
                    : isToday
                      ? "font-bold text-teal-700 ring-2 ring-teal-600 dark:text-teal-300"
                      : c.inMonth
                        ? "hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        : "text-zinc-400 hover:bg-zinc-100 dark:text-zinc-600 dark:hover:bg-zinc-800"
                }`}
              >
                <span className="leading-none">{c.date}</span>
                <span className="mt-1 flex h-1.5 gap-0.5" aria-hidden>
                  {items.slice(0, 3).map((a) => (
                    <span
                      key={a.id}
                      className={`h-1.5 w-1.5 rounded-full ${isSelected ? "bg-white" : past ? "bg-zinc-400" : "bg-teal-600 dark:bg-teal-400"}`}
                    />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        {offset !== 0 || picked ? (
          <div className="mt-2 text-center">
            <button type="button" onClick={backToToday} className="rounded-full px-3 py-1 text-sm font-medium text-teal-700 hover:bg-teal-50 dark:text-teal-300 dark:hover:bg-teal-950">
              Voltar para hoje
            </button>
          </div>
        ) : null}
      </div>

      {selectedInView ? (
        <div className="flex flex-col gap-2" aria-label="Compromissos do dia escolhido">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-zinc-600 first-letter:uppercase dark:text-zinc-300">
              {selected === today ? "Hoje" : dayTitle(selected)}
            </h2>
            <Link
              href={`/agenda/editar/?dia=${selected}`}
              className="shrink-0 rounded-full border border-teal-600 px-3 py-1 text-sm font-medium text-teal-800 hover:bg-teal-50 dark:text-teal-200 dark:hover:bg-teal-950"
            >
              + Marcar neste dia
            </Link>
          </div>
          {ofSelected.length ? (
            <ul className="flex flex-col gap-2">
              {ofSelected.map((a) => (
                <AgendaItem key={a.id} a={a} now={now} past={selected < today} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-zinc-500">Nada marcado neste dia.</p>
          )}
        </div>
      ) : null}
    </section>
  );
}
