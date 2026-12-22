"use client";

import { useEffect, useState } from "react";
import { withBase } from "@/lib/base-path";
// Escuta o aviso de instalação do navegador desde a abertura do app.
import "@/lib/install";

/**
 * Registra o Service Worker (public/sw.js) uma vez por carregamento.
 * O escopo é a raiz do app (basePath) para receber push de qualquer tela.
 * `updateViaCache: "none"` substitui o cabeçalho no-cache, que o GitHub
 * Pages não deixa configurar.
 */
export function ServiceWorkerRegister() {
  const [update, setUpdate] = useState(false);

  // Publicação nova (o sw.js avisa): logo na abertura, sem a pessoa ter mexido, recarrega sozinho;
  // depois disso, mostra "Atualizar" para não interromper o que ela está fazendo.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const openedAt = performance.now();
    let touched = false;
    const touch = () => {
      touched = true;
    };
    const onMessage = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type !== "klin:nova-versao") return;
      let recent = false;
      try {
        recent = Date.now() - Number(sessionStorage.getItem("klin:atualizou") ?? 0) < 60_000;
        if (!recent) sessionStorage.setItem("klin:atualizou", String(Date.now()));
      } catch {
        recent = true;
      }
      // Uma vez por minuto no máximo: se o aviso voltar logo depois, só mostra o botão.
      if (!touched && !recent && performance.now() - openedAt < 5000) window.location.reload();
      else setUpdate(true);
    };
    window.addEventListener("pointerdown", touch, { once: true, capture: true });
    window.addEventListener("keydown", touch, { once: true, capture: true });
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("pointerdown", touch, { capture: true });
      window.removeEventListener("keydown", touch, { capture: true });
      navigator.serviceWorker.removeEventListener("message", onMessage);
    };
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register(withBase("/sw.js"), { scope: withBase("/"), updateViaCache: "none" })
      .catch(() => {
        // Falha silenciosa: o app continua funcionando sem push/offline.
      });
  }, []);

  if (!update) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-md items-center gap-3 rounded-2xl bg-zinc-900 px-4 py-3 text-sm text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-900"
    >
      <span className="flex-1">🔄 Versão nova do Klin pronta.</span>
      <button type="button" onClick={() => window.location.reload()} className="rounded-xl bg-teal-500 px-3 py-2 font-semibold text-white">
        Atualizar
      </button>
    </div>
  );
}
