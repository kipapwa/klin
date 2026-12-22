"use client";

import { useEffect, useSyncExternalStore } from "react";
import { GuardedLink as Link } from "@/components/ui/guarded-link";

/**
 * Aba "Saúde" do menu: junta Pressão e Exames. O seletor fica no topo das
 * duas telas, e a aba abre a última usada (guardada neste aparelho; só o nome
 * da tela, nenhum dado de saúde).
 */
export type HealthTab = "pressao" | "exames";
const KEY = "klin:saude";
const EVENT = "klin:saude";

export const HEALTH_HREF: Record<HealthTab, string> = { pressao: "/pressao/", exames: "/exames/" };

function read(): HealthTab {
  try {
    return localStorage.getItem(KEY) === "exames" ? "exames" : "pressao";
  } catch {
    return "pressao";
  }
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

/** Última tela de Saúde aberta (Pressão até a primeira visita). */
export function useLastHealth(): HealthTab {
  return useSyncExternalStore(subscribe, read, () => "pressao");
}

function remember(tab: HealthTab) {
  try {
    if (localStorage.getItem(KEY) === tab) return;
    localStorage.setItem(KEY, tab);
    window.dispatchEvent(new Event(EVENT));
  } catch {
    // sem armazenamento: a aba abre na Pressão
  }
}

const OPTIONS: { tab: HealthTab; label: string; icon: string }[] = [
  { tab: "pressao", label: "Pressão", icon: "❤️" },
  { tab: "exames", label: "Exames", icon: "📄" },
];

export function HealthSwitch({ current }: { current: HealthTab }) {
  useEffect(() => remember(current), [current]);
  return (
    <nav aria-label="Saúde" className="mb-4 grid grid-cols-2 gap-1 rounded-2xl bg-zinc-200/70 p-1 dark:bg-zinc-800/70">
      {OPTIONS.map((o) => {
        const on = o.tab === current;
        return (
          <Link
            key={o.tab}
            href={HEALTH_HREF[o.tab]}
            aria-current={on ? "page" : undefined}
            className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition ${on ? "bg-white text-teal-800 shadow-sm dark:bg-zinc-950 dark:text-teal-200" : "text-zinc-600 dark:text-zinc-300"}`}
          >
            <span aria-hidden>{o.icon}</span> {o.label}
          </Link>
        );
      })}
    </nav>
  );
}
