/**
 * Edge Function: disparar-lembretes
 *
 * Chamada a cada minuto pelo Supabase Cron (supabase/cron.sql), com o
 * cabeçalho x-cron-secret. Publicada com --no-verify-jwt: quem protege é o
 * segredo, comparado em tempo constante.
 *
 * Usa a chave secreta do Supabase (ignora o RLS) porque não há usuário na
 * requisição; por isso só lê o mínimo: as doses reservadas por
 * claim_due_doses(), os lembretes de agenda reservados por
 * claim_due_appointments() e as inscrições push dos donos.
 *
 * Segredos: CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
 * Logs: só contagens, nunca nomes de remédios nem de consultas.
 */
import { createClient } from "npm:@supabase/supabase-js@2.119.0";
import { DOSE_TOKEN_TTL_MS, signDose } from "../_shared/dose-token.ts";
import {
  appointmentPayload,
  type DoseMark,
  type DueAppointment,
  type DueDose,
  dosePayload,
  type PushPayload,
  timingSafeEqual,
} from "../_shared/reminders.ts";
import { vapidFromEnv } from "../_shared/vapid-env.ts";
import { sendWebPush } from "../_shared/webpush.ts";
import { secretKey } from "../_shared/supabase-keys.ts";

const env = (name: string) => Deno.env.get(name) || undefined;
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "método não permitido" });

  const secret = env("CRON_SECRET");
  if (!secret || !timingSafeEqual(req.headers.get("x-cron-secret") ?? "", secret)) {
    return json(401, { error: "não autorizado" });
  }

  const vapid = vapidFromEnv(env);
  if (!vapid) {
    console.error("[disparar-lembretes] chaves VAPID ausentes");
    return json(503, { error: "push não configurado" });
  }

  const serviceKey = secretKey(env);
  if (!serviceKey) {
    console.error("[disparar-lembretes] chave secreta do Supabase ausente (crie uma em Project Settings > API Keys)");
    return json(503, { error: "servidor não configurado" });
  }
  const admin = createClient(env("SUPABASE_URL")!, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [dosesRes, apptRes] = await Promise.all([admin.rpc("claim_due_doses"), admin.rpc("claim_due_appointments")]);
  if (dosesRes.error) console.error(`[disparar-lembretes] claim doses: ${dosesRes.error.code ?? "erro"}`);
  // Agenda: se o SQL novo ainda não foi aplicado, os remédios continuam funcionando.
  if (apptRes.error) console.error(`[disparar-lembretes] claim agenda: ${apptRes.error.code ?? "erro"}`);
  if (dosesRes.error && apptRes.error) return json(500, { error: "falha ao buscar lembretes" });
  const due = (dosesRes.data ?? []) as DueDose[];
  const appts = (apptRes.data ?? []) as DueAppointment[];
  if (due.length === 0 && appts.length === 0) return json(200, { doses: 0, agenda: 0, sent: 0 });

  const userIds = [...new Set([...due.map((d) => d.user_id), ...appts.map((a) => a.user_id)])];
  const { data: subs, error: subsError } = await admin
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .in("user_id", userIds);
  if (subsError) {
    console.error(`[disparar-lembretes] inscrições: ${subsError.code ?? "erro"}`);
    return json(500, { error: "falha ao buscar inscrições" });
  }

  const byUser = new Map<string, typeof subs>();
  for (const s of subs ?? []) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);

  // "Marcar como tomado" direto da notificação: assinatura válida só para esta dose.
  const markUrl = `${env("SUPABASE_URL")}/functions/v1/marcar-dose`;
  const now = new Date();
  const messages: { userId: string; payload: PushPayload; ttl: number; topic: string }[] = [];
  for (const dose of due) {
    const exp = Date.parse(dose.scheduled_for) + DOSE_TOKEN_TTL_MS;
    const token = await signDose(secret, { medicationId: dose.medication_id, userId: dose.user_id, scheduledFor: dose.scheduled_for, exp });
    const mark: DoseMark = { exp, token, markUrl };
    // TTL de 30 min: lembrete que chega muito depois perde o sentido.
    messages.push({ userId: dose.user_id, payload: dosePayload(dose, mark), ttl: 1800, topic: `d${dose.medication_id.replace(/-/g, "").slice(0, 31)}` });
  }
  for (const a of appts) {
    // Vale até a hora do compromisso.
    const ttl = Math.max(60, Math.min(86_400, Math.floor((Date.parse(a.scheduled_at) - now.getTime()) / 1000)));
    messages.push({ userId: a.user_id, payload: appointmentPayload(a, now), ttl, topic: `a${a.appointment_id.replace(/-/g, "").slice(0, 31)}` });
  }

  const jobs = messages.flatMap((m) =>
    (byUser.get(m.userId) ?? []).map(async (sub) => ({
      subId: sub.id as string,
      result: await sendWebPush(sub, m.payload, vapid, { ttl: m.ttl, urgency: "high", topic: m.topic }),
    })),
  );
  const results = await Promise.all(jobs);

  const gone = results.filter((r) => !r.result.ok && r.result.gone).map((r) => r.subId);
  const delivered = [...new Set(results.filter((r) => r.result.ok).map((r) => r.subId))];
  if (gone.length) await admin.from("push_subscriptions").delete().in("id", gone);
  if (delivered.length) {
    await admin.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).in("id", delivered);
  }

  const failed = results.filter((r) => !r.result.ok && !r.result.gone);
  for (const f of failed) {
    if (!f.result.ok) console.error(`[disparar-lembretes] envio falhou: status=${f.result.status ?? "rede"}`);
  }
  console.log(`[disparar-lembretes] doses=${due.length} agenda=${appts.length} enviados=${results.length - failed.length - gone.length} expirados=${gone.length} falhas=${failed.length}`);
  return json(200, { doses: due.length, agenda: appts.length, sent: results.length - failed.length - gone.length, removed: gone.length, failed: failed.length });
});
