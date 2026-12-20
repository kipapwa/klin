import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { MedicationList } from "@/components/medications/medication-list";
import { Spinner } from "@/components/ui/spinner";

export const metadata: Metadata = { title: "Remédios" };

export default function MedicationsPage() {
  return (
    <AppShell title="Remédios">
      <Suspense fallback={<Spinner label="Carregando…" />}>
        <MedicationList />
      </Suspense>
    </AppShell>
  );
}
