/** Conteúdo das notificações de dose (puro, testável no Node). */

export type NotificationPrivacy = "discreet" | "detailed";

export interface DueDose {
  medication_id: string;
  user_id: string;
  name: string;
  dosage: string | null;
  scheduled_for: string;
  privacy: NotificationPrivacy;
}

/** Formato lido pelo public/sw.js (ver o contrato no topo daquele arquivo). */
export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  dose?: {
    medicationId: string;
    scheduledFor: string;
    /** Marcar direto da notificação (ver dose-token.ts). Sem isto, o botão abre o app. */
    exp?: number;
    token?: string;
    markUrl?: string;
  };
}

/** Assinatura que autoriza marcar esta dose pelo Service Worker. */
export interface DoseMark {
  exp: number;
  token: string;
  markUrl: string;
}

export const DISCREET_BODY = "Hora da sua medicação programada.";

/**
 * Modo discreto (padrão): a tela bloqueada não revela o remédio.
 * O id do remédio vai no payload (cifrado ponta a ponta) só para o botão
 * "Marcar como tomado" saber qual dose é.
 */
export function dosePayload(dose: DueDose, mark?: DoseMark): PushPayload {
  const detailed = dose.privacy === "detailed";
  return {
    title: "Klin",
    body: detailed ? `Hora de tomar ${dose.name}${dose.dosage ? ` — ${dose.dosage}` : ""}.`.slice(0, 200) : DISCREET_BODY,
    url: "medicamentos/",
    tag: `dose-${dose.medication_id}`,
    dose: { medicationId: dose.medication_id, scheduledFor: new Date(dose.scheduled_for).toISOString(), ...(mark ?? {}) },
  };
}

export function testPayload(): PushPayload {
  return { title: "Klin", body: "Notificações ativadas neste aparelho ✓", url: "ajustes/", tag: "teste" };
}

/** Comparação em tempo constante (o segredo do agendador não vaza por tempo de resposta). */
export function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

// ---------------------------------------------------------------------
// Agenda (consultas e exames): lembrete na véspera e pouco antes.
// ---------------------------------------------------------------------

export type AppointmentKind = "consultation" | "exam" | "follow_up" | "procedure" | "other";

export interface DueAppointment {
  appointment_id: string;
  user_id: string;
  kind: AppointmentKind;
  title: string;
  location: string | null;
  scheduled_at: string;
  stage: "day" | "soon";
  privacy: NotificationPrivacy;
  timezone: string;
}

const KIND_TEXT: Record<AppointmentKind, string> = {
  consultation: "Consulta",
  exam: "Exame",
  follow_up: "Retorno",
  procedure: "Procedimento",
  other: "Compromisso",
};

function safeZone(tz: string): string {
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: tz });
    return tz;
  } catch {
    return "America/Sao_Paulo";
  }
}

/** "hoje às 14:30", "amanhã às 08:00" ou "25/11 às 08:00", no fuso da pessoa. */
export function whenText(iso: string, now: Date, timeZone: string): string {
  const tz = safeZone(timeZone);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });
  const time = new Intl.DateTimeFormat("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
  const target = day.format(new Date(iso));
  const today = day.format(now);
  const tomorrow = day.format(new Date(now.getTime() + 86_400_000));
  const label =
    target === today
      ? "hoje"
      : target === tomorrow
        ? "amanhã"
        : new Intl.DateTimeFormat("pt-BR", { timeZone: tz, day: "2-digit", month: "2-digit" }).format(new Date(iso));
  return `${label} às ${time}`;
}

/**
 * Modo discreto (padrão): a tela bloqueada não diz qual consulta/exame é.
 * Ao tocar, abre o compromisso no app (só o id opaco vai no caminho).
 */
export function appointmentPayload(a: DueAppointment, now: Date): PushPayload {
  const when = whenText(a.scheduled_at, now, a.timezone);
  const detailed = a.privacy === "detailed";
  const body = detailed
    ? `${KIND_TEXT[a.kind] ?? "Compromisso"} ${when}: ${a.title}${a.location ? ` · ${a.location}` : ""}.`
    : `Você tem um compromisso de saúde ${when}.`;
  return {
    title: a.stage === "soon" ? "Klin · daqui a pouco" : "Klin · lembrete",
    body: body.slice(0, 200),
    url: `agenda/detalhe/?id=${a.appointment_id}`,
    tag: `agenda-${a.appointment_id}`,
  };
}
