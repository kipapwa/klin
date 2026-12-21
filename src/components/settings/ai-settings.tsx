"use client";

import { useEffect, useRef, useState } from "react";
import { useScreen } from "@/hooks/use-screen";
import { UserFacingError } from "@/lib/records";
import {
  AI_LABEL,
  AI_NAMES,
  aiOrder,
  durationLabel,
  failureLabel,
  getAiFirst,
  setAiFirst,
  testAi,
  type AiName,
  type AiTestResult,
} from "@/lib/ai-test";

type Outcome = { kind: "idle" } | { kind: "testing" } | { kind: "done"; result: AiTestResult } | { kind: "error"; message: string };

const IDLE: Record<AiName, Outcome> = { gemini: { kind: "idle" }, groq: { kind: "idle" } };

const segment = (on: boolean) =>
  `rounded-lg py-2.5 text-sm font-semibold transition-colors ${on ? "bg-white text-teal-800 shadow-sm dark:bg-zinc-800 dark:text-teal-200" : "text-zinc-600 dark:text-zinc-400"}`;

function Result({ outcome }: { outcome: Outcome }) {
  if (outcome.kind === "idle") return <p className="text-sm text-zinc-500">Ainda não testado.</p>;
  if (outcome.kind === "testing") return <p className="text-sm text-zinc-500">Testando…</p>;
  if (outcome.kind === "error") {
    return (
      <p className="text-sm">
        <strong className="text-red-700 dark:text-red-400">❌ Não deu para testar</strong>
        <span className="mt-0.5 block break-words text-zinc-600 dark:text-zinc-400">{outcome.message}</span>
      </p>
    );
  }
  const r = outcome.result;
  if (r.ok) {
    return (
      <div className="text-sm">
        <p>
          <strong className="text-teal-800 dark:text-teal-300">✅ Funcionando</strong>
          <span className="text-zinc-600 dark:text-zinc-400"> · respondeu em {durationLabel(r.ms)} · {r.modelo}</span>
        </p>
        {r.titulo ? (
          <p className="mt-1.5 rounded-xl bg-zinc-50 px-3 py-2 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
            <span className="block font-semibold">{r.titulo}</span>
            {r.resumo ? <span className="block">{r.resumo}</span> : null}
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <div className="text-sm">
      <p>
        <strong className="text-red-700 dark:text-red-400">❌ Não respondeu</strong>
        <span className="text-zinc-600 dark:text-zinc-400">
          {" "}
          · {failureLabel(r)}
          {r.ms > 0 ? ` · ${durationLabel(r.ms)}` : ""} · {r.modelo}
        </span>
      </p>
      {r.erro ? <p className="mt-1 break-words text-zinc-600 dark:text-zinc-400">{r.erro}</p> : null}
    </div>
  );
}

/** Ajustes → IA: qual IA tenta primeiro e um teste de cada uma, sozinha. */
export function AiSettings() {
  // Tela fixa: desenha na hora; só a ordem vem do banco (guardada da última visita).
  const screen = useScreen("ia-ordem", getAiFirst);
  const first: AiName = screen.data ?? "gemini";
  const [outcomes, setOutcomes] = useState<Record<AiName, Outcome>>(IDLE);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const set = (ia: AiName, o: Outcome) => {
    if (alive.current) setOutcomes((all) => ({ ...all, [ia]: o }));
  };

  async function run(ia: AiName) {
    set(ia, { kind: "testing" });
    try {
      set(ia, { kind: "done", result: await testAi(ia) });
    } catch (err) {
      set(ia, { kind: "error", message: err instanceof UserFacingError ? err.message : "Algo deu errado. Tente de novo." });
    }
  }

  async function choose(next: AiName) {
    if (next === first || saving) return;
    const before = screen.data;
    setSaving(true);
    setSaveError(null);
    screen.update(next);
    try {
      await setAiFirst(next);
    } catch (err) {
      if (before) screen.update(before);
      if (alive.current) setSaveError(err instanceof UserFacingError ? err.message : "Não foi possível salvar.");
    } finally {
      if (alive.current) setSaving(false);
    }
  }

  const testing = AI_NAMES.some((ia) => outcomes[ia].kind === "testing");

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">IA: ordem e teste</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          O app usa duas IAs. Se a primeira falhar, a outra responde sozinha, e por isso você não percebe quando uma delas para. Aqui dá para
          testar cada uma.
        </p>
      </div>

      <section className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <h2 id="ia-primeiro" className="font-semibold">
          Qual IA tenta primeiro
        </h2>
        <div role="radiogroup" aria-labelledby="ia-primeiro" className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-950">
          {AI_NAMES.map((ia) => (
            <button
              key={ia}
              type="button"
              role="radio"
              aria-checked={screen.data === ia}
              disabled={screen.data === undefined || saving}
              onClick={() => void choose(ia)}
              className={segment(screen.data === ia)}
            >
              {AI_LABEL[ia].name}
            </button>
          ))}
        </div>
        {saveError ?? (screen.data === undefined ? screen.error : null) ? (
          <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-400">
            {saveError ?? screen.error}
          </p>
        ) : (
          <p className="mt-2 text-xs text-zinc-500">Vale para gravações, registros escritos, perguntas e leitura da foto da pressão.</p>
        )}
      </section>

      {aiOrder(first).map((ia) => (
        <section
          key={ia}
          aria-label={`Teste do ${AI_LABEL[ia].name}`}
          className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">{AI_LABEL[ia].name}</h2>
              <p className="text-xs text-zinc-500">
                {ia === first ? "Principal: tenta primeiro" : `Reserva: quando o ${AI_LABEL[first].name} falha`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void run(ia)}
              disabled={outcomes[ia].kind === "testing"}
              className="rounded-xl border border-teal-700 px-4 py-2 text-sm font-semibold text-teal-800 disabled:opacity-50 dark:border-teal-400 dark:text-teal-200"
            >
              Testar
            </button>
          </div>
          <div className="mt-3" aria-live="polite">
            <Result outcome={outcomes[ia]} />
          </div>
        </section>
      ))}

      <button
        type="button"
        disabled={testing}
        onClick={() => AI_NAMES.forEach((ia) => void run(ia))}
        className="rounded-xl bg-teal-700 py-3 font-semibold text-white disabled:opacity-60"
      >
        Testar as duas
      </button>
      <p className="text-center text-xs text-zinc-500">
        O teste manda um relato de exemplo, não os seus dados. Cada IA testada gasta 1 do limite diário de uso.
      </p>
    </div>
  );
}
