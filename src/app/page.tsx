import { AppShell } from "@/components/app-shell";
import { TimelineScreen } from "@/components/records/timeline-screen";

export default function Home() {
  return (
    <AppShell>
      <TimelineScreen />
    </AppShell>
  );
}
