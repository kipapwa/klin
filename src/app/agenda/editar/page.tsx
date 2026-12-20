import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { AgendaFormPage } from "@/components/agenda/agenda-form";
import { Spinner } from "@/components/ui/spinner";

export const metadata: Metadata = { title: "Compromisso" };

export default function AgendaEditPage() {
  return (
    <AppShell title="Compromisso" back="/agenda/">
      <Suspense fallback={<Spinner label="Carregando…" />}>
        <AgendaFormPage />
      </Suspense>
    </AppShell>
  );
}
