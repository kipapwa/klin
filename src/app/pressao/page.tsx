import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { HealthSwitch } from "@/components/health-switch";
import { PressureScreen } from "@/components/pressure/pressure-screen";

export const metadata: Metadata = { title: "Pressão" };

export default function PressurePage() {
  return (
    <AppShell title="Pressão">
      <HealthSwitch current="pressao" />
      <PressureScreen />
    </AppShell>
  );
}
