import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { HealthSwitch } from "@/components/health-switch";
import { ExamList } from "@/components/exams/exam-list";

export const metadata: Metadata = { title: "Exames" };

export default function ExamsPage() {
  return (
    <AppShell title="Exames">
      <HealthSwitch current="exames" />
      <ExamList />
    </AppShell>
  );
}
