import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { ExamList } from "@/components/exams/exam-list";

export const metadata: Metadata = { title: "Exames" };

export default function ExamsPage() {
  return (
    <AppShell title="Exames">
      <ExamList />
    </AppShell>
  );
}
