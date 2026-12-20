import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { ExamList } from "@/components/exams/exam-list";
import { Fab } from "@/components/bottom-nav";
import { PlusIcon } from "@/components/ui/icons";

export const metadata: Metadata = { title: "Exames" };

export default function ExamsPage() {
  return (
    <AppShell title="Exames">
      <ExamList />
      <Fab href="/exames/editar/" label="Guardar exame">
        <PlusIcon size={30} />
      </Fab>
    </AppShell>
  );
}
