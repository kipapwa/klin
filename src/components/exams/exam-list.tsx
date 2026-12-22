"use client";

import Link from "next/link";
import { useState } from "react";
import { AskAiButton } from "@/components/ai/ask-ai";
import { Spinner } from "@/components/ui/spinner";
import { useScreen } from "@/hooks/use-screen";
import { EXAM_KIND_ICON, EXAM_KIND_LABEL, EXAM_KIND_ORDER, examDateLabel, filterExams, groupByYear, type Exam, type ExamKind } from "@/lib/exam";
import { countWithoutText } from "@/lib/exam-report";
import { listExams } from "@/lib/exams";
import { prepareExamsReport } from "@/lib/export-report";

/** O que a IA vai ler (aparece na folha do "Perguntar à IA"). */
function aiNote(shown: Exam[], filtered: boolean): string {
  const n = shown.length;
  const what = filtered
    ? n === 1 ? "o exame que aparece na lista" : `os ${n} exames que aparecem na lista`
    : n === 1 ? "seu exame" : `seus ${n} exames`;
  const unread = countWithoutText(shown.map((e) => ({ ...e, content_md: null })));
  const tip = unread
    ? ` ${n === 1 ? "Ele ainda não foi lido" : unread === 1 ? "1 deles ainda não foi lido" : `${unread} deles ainda não foram lidos`}: abra o exame, toque no lápis e use "Preencher com a IA" para a IA conhecer o conteúdo.`
    : "";
  return `A IA vai ler ${what}, com o texto e o resumo${n === 1 ? "" : " de cada um"}.${tip}`;
}

/** Filtro por tipo: cartões do mesmo tamanho, numa fileira (todos à vista, sem rolar para o lado). */
const kindCard = (on: boolean) =>
  `flex min-w-0 flex-col items-center gap-0.5 rounded-2xl px-1 py-2.5 transition-transform active:scale-95 ${
    on
      ? "bg-teal-700 text-white shadow-md shadow-teal-900/20"
      : "bg-white text-zinc-700 ring-1 ring-zinc-200 hover:bg-zinc-50 dark:bg-zinc-900 dark:text-zinc-200 dark:ring-zinc-700"
  }`;

function KindCard({ on, icon, label, n, onClick }: { on: boolean; icon: string; label: string; n: number; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick} className={kindCard(on)}>
      <span aria-hidden className="text-xl leading-none">
        {icon}
      </span>
      <span className="w-full hyphens-auto break-words text-center text-xs font-semibold leading-tight">{label}</span>
      <span className={`text-[11px] leading-none ${on ? "text-teal-100" : "text-zinc-500"}`}>{n}</span>
    </button>
  );
}

function Item({ e }: { e: Exam }) {
  const files = e.files.length;
  return (
    <li>
      <Link
        href={`/exames/detalhe/?id=${e.id}`}
        className="flex items-center gap-3 rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm transition hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:bg-zinc-800"
      >
        <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-xl dark:bg-zinc-800">
          {EXAM_KIND_ICON[e.kind]}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-zinc-500">
            {EXAM_KIND_LABEL[e.kind]} · {examDateLabel(e.exam_date)}
          </span>
          <span className="block truncate font-semibold">{e.title}</span>
          {e.place ? <span className="block truncate text-sm text-zinc-600 dark:text-zinc-400">{e.place}</span> : null}
        </span>
        <span className="shrink-0 rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
          {files === 0 ? "Texto" : files === 1 ? "1 arquivo" : `${files} arquivos`}
        </span>
      </Link>
    </li>
  );
}

/**
 * Aba Exames: resultados guardados (PDF ou fotos), do mais recente, por ano.
 * Busca e filtro por tipo no aparelho (a lista inteira já está guardada):
 * o termo buscado não vai para o banco nem para a URL.
 */
export function ExamList() {
  const screen = useScreen("exames", listExams);
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<ExamKind | null>(null);

  if (screen.loading) return <Spinner label="Carregando os exames…" />;
  if (!screen.data) return <p role="alert" className="text-sm text-red-700">{screen.error}</p>;

  const all = screen.data;
  // Só os tipos que existem, com a quantidade; o filtro aparece com 2 tipos ou mais.
  const counts = EXAM_KIND_ORDER.map((k) => ({ k, n: all.filter((e) => e.kind === k).length })).filter((c) => c.n > 0);
  const active = kind && counts.some((c) => c.k === kind) ? kind : null;
  const shown = filterExams(all, query, active);
  const groups = groupByYear(shown);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">Seus exames</h1>
      {all.length > 0 ? (
        <AskAiButton
          scope="exams"
          disabled={shown.length === 0}
          prepare={() => prepareExamsReport(shown.length === all.length ? null : shown.map((e) => e.id))}
          scopeNote={aiNote(shown, shown.length !== all.length)}
        />
      ) : null}
      {all.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 p-5 text-center text-sm text-zinc-500 dark:border-zinc-700">
          <p className="text-3xl" aria-hidden>
            📄
          </p>
          <p className="mt-2">Nenhum exame guardado.</p>
          <p>Toque no + para guardar o PDF do laboratório ou tirar foto do resultado em papel. Só você vê.</p>
        </div>
      ) : (
        <>
          <input
            id="exam-search"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            placeholder="Buscar: hemograma, ultrassom, laboratório…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full rounded-xl border border-zinc-300 bg-white px-4 py-3 text-base outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 dark:border-zinc-700 dark:bg-zinc-900"
          />
          {counts.length > 1 ? (
            <div role="radiogroup" aria-label="Tipo de exame" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${counts.length + 1}, minmax(0, 1fr))` }}>
              <KindCard on={active === null} icon="🗂️" label="Todos" n={all.length} onClick={() => setKind(null)} />
              {counts.map(({ k, n }) => (
                <KindCard key={k} on={active === k} icon={EXAM_KIND_ICON[k]} label={EXAM_KIND_LABEL[k]} n={n} onClick={() => setKind(active === k ? null : k)} />
              ))}
            </div>
          ) : null}
          {groups.length === 0 ? (
            <p className="text-sm text-zinc-500">Nenhum exame encontrado.</p>
          ) : (
            groups.map((g) => (
              <section key={g.year} className="flex flex-col gap-2">
                <h2 className="text-sm font-semibold text-zinc-600 dark:text-zinc-300">{g.year}</h2>
                <ul className="flex flex-col gap-2" aria-label={`Exames de ${g.year}`}>
                  {g.items.map((e) => (
                    <Item key={e.id} e={e} />
                  ))}
                </ul>
              </section>
            ))
          )}
        </>
      )}
    </div>
  );
}
