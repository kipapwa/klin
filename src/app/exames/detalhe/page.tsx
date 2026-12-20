import type { Metadata } from "next";
import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";
import { ExamDetail } from "@/components/exams/exam-detail";
import { Spinner } from "@/components/ui/spinner";

export const metadata: Metadata = { title: "Exame" };

export default function ExamDetailPage() {
  return (
    <AppShell title="Exame" back="/exames/">
      <Suspense fallback={<Spinner label="Carregando…" />}>
        <ExamDetail />
      </Suspense>
    </AppShell>
  );
}
