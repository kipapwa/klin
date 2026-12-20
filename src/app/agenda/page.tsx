import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { AgendaList } from "@/components/agenda/agenda-list";

export const metadata: Metadata = { title: "Agenda" };

export default function AgendaPage() {
  return (
    <AppShell title="Agenda">
      <AgendaList />
    </AppShell>
  );
}
