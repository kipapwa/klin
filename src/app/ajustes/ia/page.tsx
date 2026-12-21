import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { AiSettings } from "@/components/settings/ai-settings";

export const metadata: Metadata = { title: "IA" };

export default function AiSettingsPage() {
  return (
    <AppShell title="IA" back="/ajustes/">
      <AiSettings />
    </AppShell>
  );
}
