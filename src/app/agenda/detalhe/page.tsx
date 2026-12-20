import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { AgendaDetail } from "@/components/agenda/agenda-detail";
import { Spinner } from "@/components/ui/spinner";

export const metadata: Metadata = { title: "Compromisso" };

export default function AgendaDetailPage() {
  return (
    <AppShell title="Compromisso" back="/agenda/">
      <Suspense fallback={<Spinner label="Carregando…" />}>
        <AgendaDetail />
      </Suspense>
    </AppShell>
  );
}
