import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { AgendaList } from "@/components/agenda/agenda-list";
import { Fab } from "@/components/bottom-nav";
import { PlusIcon } from "@/components/ui/icons";

export const metadata: Metadata = { title: "Agenda" };

export default function AgendaPage() {
  return (
    <AppShell title="Agenda">
      <AgendaList />
      <Fab href="/agenda/editar/" label="Novo compromisso">
        <PlusIcon size={30} />
      </Fab>
    </AppShell>
  );
}
