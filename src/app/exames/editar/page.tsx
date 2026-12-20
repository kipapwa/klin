import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ExamFormPage } from "@/components/exams/exam-form";
import { Spinner } from "@/components/ui/spinner";

export const metadata: Metadata = { title: "Exame" };

export default function ExamEditPage() {
  return (
    <AppShell title="Exame" back="/exames/">
      <Suspense fallback={<Spinner label="Carregando…" />}>
        <ExamFormPage />
      </Suspense>
    </AppShell>
  );
}
