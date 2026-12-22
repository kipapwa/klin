"use client";

import { GuardedLink as Link } from "@/components/ui/guarded-link";
import { usePathname } from "next/navigation";
import { HEALTH_HREF, useLastHealth } from "@/components/health-switch";
import { CalendarIcon, HeartPulseIcon, MicIcon, PillIcon, PlusIcon, TimelineIcon } from "@/components/ui/icons";

const TABS = [
  {
    href: "/",
    label: "Registros",
    Icon: TimelineIcon,
    match: (p: string) => p === "/" || p.startsWith("/registro") || p.startsWith("/gravar"),
  },
  { href: "/medicamentos/", label: "Remédios", Icon: PillIcon, match: (p: string) => p.startsWith("/medicamentos") },
  // Pressão e Exames: uma aba só, com o seletor no topo (abre a última usada).
  { href: HEALTH_HREF.pressao, label: "Saúde", Icon: HeartPulseIcon, match: (p: string) => p.startsWith("/pressao") || p.startsWith("/exames") },
  { href: "/agenda/", label: "Agenda", Icon: CalendarIcon, match: (p: string) => p.startsWith("/agenda") },
];
// Ajustes fica na engrenagem do cabeçalho (AppShell): 4 abas + o botão do meio.

type Tab = (typeof TABS)[number];

/**
 * O botão do meio muda com a aba: gravar na Linha do tempo (e no resto),
 * adicionar nas abas que têm um cadastro próprio.
 */
function centerAction(pathname: string): { href?: string; label: string; record: boolean } {
  if (pathname.startsWith("/medicamentos")) return { href: "/medicamentos/editar/", label: "Adicionar remédio", record: false };
  if (pathname.startsWith("/agenda")) return { href: "/agenda/editar/", label: "Novo compromisso", record: false };
  if (pathname.startsWith("/exames")) return { href: "/exames/editar/", label: "Guardar exame", record: false };
  if (pathname.startsWith("/pressao")) return { label: "Nova medição", record: false };
  return { href: "/gravar/", label: "Novo registro", record: true };
}

/** Na Pressão o lançamento fica no topo da própria tela: o botão leva até ele. */
function focusNewReading() {
  const field = document.querySelector<HTMLInputElement>("#tela #bp-sys");
  if (!field) return;
  field.scrollIntoView({ behavior: "smooth", block: "center" });
  field.focus({ preventScroll: true });
}

const CENTER =
  "flex h-14 w-14 -translate-y-3 items-center justify-center rounded-full bg-teal-700 text-white shadow-lg shadow-teal-900/30 ring-4 ring-white transition hover:bg-teal-800 active:scale-95 dark:ring-zinc-950";

function TabLink({ tab, pathname, href: hrefOverride }: { tab: Tab; pathname: string; href?: string }) {
  const { label, Icon, match } = tab;
  const href = hrefOverride ?? tab.href;
  const active = match(pathname);
  return (
    <li className="min-w-0 flex-1">
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className="group flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium"
      >
        <span
          className={`flex h-8 w-11 items-center justify-center rounded-full transition-colors ${active ? "bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-100" : "text-zinc-500 group-hover:bg-zinc-100 dark:group-hover:bg-zinc-900"}`}
        >
          <Icon size={22} />
        </span>
        <span className={active ? "text-teal-800 dark:text-teal-200" : "text-zinc-500"}>{label}</span>
      </Link>
    </li>
  );
}

/** Menu inferior com ícones (padrão de app de celular) e o botão de adicionar/gravar no meio. */
export function BottomNav() {
  // usePathname já vem sem o basePath.
  const pathname = usePathname() ?? "/";
  const action = centerAction(pathname);
  const icon = action.record ? <MicIcon size={26} /> : <PlusIcon size={28} />;
  const health = HEALTH_HREF[useLastHealth()];
  const half = Math.ceil(TABS.length / 2);
  return (
    <nav
      aria-label="Navegação principal"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-zinc-200/80 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-950/95"
    >
      <ul className="mx-auto flex max-w-2xl px-0.5">
        {TABS.slice(0, half).map((tab) => (
          <TabLink key={tab.href} tab={tab} pathname={pathname} />
        ))}
        <li className="flex w-20 flex-none items-start justify-center">
          {action.href ? (
            <Link href={action.href} aria-label={action.label} title={action.label} className={CENTER}>
              {icon}
            </Link>
          ) : (
            <button type="button" aria-label={action.label} title={action.label} onClick={focusNewReading} className={CENTER}>
              {icon}
            </button>
          )}
        </li>
        {TABS.slice(half).map((tab) => (
          <TabLink key={tab.href} tab={tab} pathname={pathname} href={tab.label === "Saúde" ? health : undefined} />
        ))}
      </ul>
    </nav>
  );
}
