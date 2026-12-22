"use client";

import { useState } from "react";
import { ReportPreviewSheet } from "@/components/reports/report-preview";
import { prepareVisitSummary } from "@/lib/export-report";
import { VISIT_PERIODS, type VisitPeriod } from "@/lib/visit-summary";

const PERIOD_LABEL: Record<string, string> = { ultima: "Desde a última", 30: "30 dias", 90: "90 dias", 180: "6 meses" };

/**
 * "Resumo para a consulta": junta perguntas, remédios (com adesão),
 * registros, pressão e exames do período numa página para mostrar ao médico.
 * Prévia na tela + PDF, montados no aparelho.
 */
export function VisitSummaryButton({ appointmentId }: { appointmentId: string }) {
  const [open, setOpen] = useState(false);
  const [period, setPeriod] = useState<VisitPeriod>("ultima");

  const chip = (on: boolean) =>
    `flex-1 rounded-xl px-2 py-2.5 text-sm font-medium ${on ? "bg-teal-700 text-white" : "border border-zinc-300 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"}`;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex flex-col items-start gap-0.5 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3 text-left hover:bg-teal-100 dark:border-teal-900 dark:bg-teal-950"
      >
        <span className="text-sm font-semibold text-teal-900 dark:text-teal-100">📋 Resumo para levar à consulta</span>
        <span className="text-xs text-teal-800 dark:text-teal-300">Perguntas, remédios, registros, pressão e exames desde a última consulta, em PDF.</span>
      </button>
      <ReportPreviewSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Resumo para a consulta"
        loadKey={String(period)}
        load={() => prepareVisitSummary(appointmentId, period)}
        controls={
          <div role="radiogroup" aria-label="Período do resumo" className="flex gap-1.5">
            {VISIT_PERIODS.map((p) => (
              <button key={p} type="button" role="radio" aria-checked={period === p} onClick={() => setPeriod(p)} className={chip(period === p)}>
                {PERIOD_LABEL[String(p)]}
              </button>
            ))}
          </div>
        }
      />
    </>
  );
}
