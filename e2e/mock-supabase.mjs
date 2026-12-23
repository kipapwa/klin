// Supabase falso (só para teste E2E) + servidor estático do out/.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { slotAfter } from "../src/lib/doses.ts";
import { parseMarkRequest, verifyDose } from "../supabase/functions/_shared/dose-token.ts";

/** Segredo de assinatura das doses no teste (no Supabase real: derivado do CRON_SECRET). */
export const E2E_DOSE_SECRET = "segredo-e2e-marcar-dose";

/** gatilho medication_logs_advance_schedule */
function advance(log) {
  const m = state.meds.find((x) => x.id === log.medication_id);
  if (m && (!m.next_dose_at || Date.parse(m.next_dose_at) <= Date.parse(log.scheduled_for))) {
    const next = slotAfter(m, Date.parse(log.scheduled_for), false);
    m.next_dose_at = next === null ? null : new Date(next).toISOString();
    if (next === null && m.ends_at) m.is_active = false;
  }
}

export const state = {
  uploads: {}, records: [], meds: [], logs: [], calls: [], subs: [], analyses: [],
  profile: { id: "11111111-1111-4111-8111-111111111111", timezone: "America/Sao_Paulo", notification_privacy: "discreet", ai_first: "gemini" },
};
const H = 3_600_000;

/** Imita o gatilho medications_compute_schedule (tolerância de 1 h). */
// Mesma lógica de agenda do app (espelha as funções do banco).
function schedule(m, recompute) {
  m.schedule_type ??= "interval";
  m.dose_times ??= [];
  m.timezone ??= "America/Sao_Paulo";
  const start = Date.parse(m.starts_at);
  m.ends_at = m.duration_days ? new Date(start + m.duration_days * 24 * H).toISOString() : null;
  if (recompute) {
    const next = slotAfter(m, Date.now() - H, true);
    m.next_dose_at = next === null ? null : new Date(next).toISOString();
  }
  return m;
}
const USER = {
  id: "11111111-1111-4111-8111-111111111111", email: "teste@exemplo.com", aud: "authenticated",
  role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(),
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const JWT = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER.id, exp: Math.floor(Date.now() / 1000) + 3600, role: "authenticated" })}.sig`;

const readBody = (req) => new Promise((r) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => r(Buffer.concat(c))); });
/** Upload do supabase-js: multipart com o arquivo (Blob) ou o corpo puro. Devolve os bytes do arquivo. */
function fileFromUpload(raw, contentType = "") {
  const m = /boundary=(.+)$/.exec(contentType);
  if (!m) return { data: raw, type: contentType };
  const boundary = Buffer.from(`--${m[1]}`);
  let start = raw.indexOf(boundary);
  while (start >= 0) {
    const next = raw.indexOf(boundary, start + boundary.length);
    if (next < 0) break;
    const part = raw.subarray(start + boundary.length + 2, next - 2); // sem \r\n das pontas
    const sep = part.indexOf("\r\n\r\n");
    const head = part.subarray(0, sep).toString("latin1");
    if (/filename=/i.test(head) || /content-type:/i.test(head)) {
      return { data: Buffer.from(part.subarray(sep + 4)), type: /content-type:\s*([^\r\n]+)/i.exec(head)?.[1] ?? "application/octet-stream" };
    }
    start = next;
  }
  return { data: raw, type: contentType };
}

const send = (res, status, data, headers = {}) => {
  res.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Expose-Headers": "*", ...headers });
  res.end(data === undefined ? "" : typeof data === "string" || Buffer.isBuffer(data) ? data : JSON.stringify(data));
};

export function startSupabase(port) {
  return new Promise((ok) => http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://x");
    const p = url.pathname;
    if (req.method === "OPTIONS") return send(res, 204, undefined, { "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" });
    const raw = await readBody(req);
    state.calls.push(`${req.method} ${p}`);
    const authed = (req.headers.authorization || "") === `Bearer ${JWT}`;
    const one = (req.headers.accept || "").includes("vnd.pgrst.object");

    if (p === "/auth/v1/otp") return send(res, 200, {});
    if (p === "/auth/v1/verify") {
      const b = JSON.parse(raw);
      if (b.token !== "123456") return send(res, 403, { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" });
      return send(res, 200, { access_token: JWT, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "r1", user: USER });
    }
    if (p === "/auth/v1/user") return authed ? send(res, 200, USER) : send(res, 401, { msg: "invalid" });
    if (p === "/auth/v1/logout") return send(res, 204);

    // Marcar dose pela notificação: sem login, autorizado pela assinatura (mesmo código da função real).
    if (p === "/functions/v1/marcar-dose" && req.method === "POST") {
      let mark = null;
      try {
        mark = parseMarkRequest(JSON.parse(raw));
      } catch {
        // corpo inválido
      }
      state.calls.push("POST marcar-dose");
      if (!mark) return send(res, 400, { error: "pedido inválido" });
      if (mark.exp < Date.now()) return send(res, 410, { error: "lembrete expirado" });
      const med = state.meds.find((x) => x.id === mark.medicationId);
      if (!med || !(await verifyDose(E2E_DOSE_SECRET, { ...mark, userId: state.profile.id }, mark.token))) return send(res, 403, { error: "não autorizado" });
      if (state.logs.some((l) => l.medication_id === mark.medicationId && Date.parse(l.scheduled_for) === Date.parse(mark.scheduledFor))) {
        return send(res, 200, { status: "already" });
      }
      const log = { id: crypto.randomUUID(), medication_id: mark.medicationId, scheduled_for: mark.scheduledFor, status: "taken", taken_at: new Date().toISOString(), source: "notification" };
      state.logs.push(log);
      advance(log);
      return send(res, 200, { status: "taken" });
    }
    if (!authed && !p.startsWith("/storage/v1/object/sign/")) return send(res, 401, { message: "no auth" });

    if (p === "/rest/v1/medical_records") {
      if (req.method === "GET") {
        const idParam = url.searchParams.get("id") ?? "";
        const id = idParam.startsWith("eq.") ? idParam.slice(3) : null;
        const clientId = url.searchParams.get("client_id")?.replace("eq.", "");
        if (id || clientId) {
          const r = state.records.find((x) => (id ? x.id === id : x.client_id === clientId));
          return one ? (r ? send(res, 200, r) : send(res, 406, { code: "PGRST116" })) : send(res, 200, r ? [r] : []);
        }
        // Filtros da linha do tempo / relatório: in.(a,b) e wfts(portuguese).termo
        const inList = (k) => url.searchParams.get(k)?.match(/^in\.\((.*)\)$/)?.[1].split(",").map((v) => v.replace(/"/g, ""));
        const ids = inList("id");
        const cats = inList("category");
        const sevs = inList("severity");
        const recGte = url.searchParams.get("recorded_at")?.replace(/^gte\./, "");
        const search = url.searchParams.get("search")?.replace(/^wfts\(portuguese\)\./, "").toLowerCase();
        state.calls.push(`GET medical_records ${url.searchParams.toString()}`);
        const rows = state.records.filter(
          (r) =>
            (!ids || ids.includes(r.id)) &&
            (!cats || cats.includes(r.category)) &&
            (!sevs || sevs.includes(r.severity)) &&
            (!search || `${r.title} ${r.chief_complaint}`.toLowerCase().includes(search)) &&
            (!recGte || Date.parse(r.recorded_at) >= Date.parse(recGte)),
        );
        return send(res, 200, rows.sort((a, b) => b.recorded_at.localeCompare(a.recorded_at)));
      }
      if (req.method === "POST") {
        const b = JSON.parse(raw);
        if (b.client_id && state.records.some((r) => r.client_id === b.client_id)) {
          return send(res, 409, { code: "23505", message: "duplicate key value violates unique constraint" });
        }
        const rec = {
          id: crypto.randomUUID(), title: null, recorded_at: new Date().toISOString(), category: "symptom", severity: "routine",
          chief_complaint: null, history: null, observations: null, plan: null, transcript: null, icd10_codes: [], alert_signs: [],
          follow_up_in_days: null, follow_up_date: null, audio_duration_s: null, ai_provider: null, processed_at: null, ...b,
        };
        state.records.push(rec);
        return send(res, 201, one ? { id: rec.id } : [{ id: rec.id }]);
      }
      if (req.method === "PATCH") {
        const id = url.searchParams.get("id")?.replace("eq.", "");
        const r = state.records.find((x) => x.id === id);
        const patch = JSON.parse(raw);
        if (r) Object.assign(r, patch);
        state.calls.push(`PATCH medical_records ${Object.keys(patch).join(",")}`);
        return send(res, 200, r ? [{ id: r.id }] : []);
      }
      if (req.method === "DELETE") {
        const id = url.searchParams.get("id").replace("eq.", "");
        state.records = state.records.filter((r) => r.id !== id);
        return send(res, 204);
      }
    }
    if (p === "/rest/v1/medications") {
      const eq = (k) => url.searchParams.get(k)?.replace("eq.", "");
      if (req.method === "GET") {
        if (eq("id")) {
          const m = state.meds.find((x) => x.id === eq("id"));
          return one ? (m ? send(res, 200, m) : send(res, 406, { code: "PGRST116" })) : send(res, 200, m ? [m] : []);
        }
        if (eq("record_id")) return send(res, 200, state.meds.filter((m) => m.record_id === eq("record_id")));
        return send(res, 200, [...state.meds].sort((a, b) => (a.next_dose_at ?? "9").localeCompare(b.next_dose_at ?? "9")));
      }
      if (req.method === "POST") {
        const m = schedule({
          id: crypto.randomUUID(), record_id: null, dosage: null, instructions: null, duration_days: null, source: "manual",
          is_active: true, notifications_enabled: true, ...JSON.parse(raw),
        }, true);
        state.meds.push(m);
        return send(res, 201, one ? { id: m.id } : [{ id: m.id }]);
      }
      if (req.method === "PATCH") {
        const m = state.meds.find((x) => x.id === eq("id"));
        const patch = JSON.parse(raw);
        const reschedule = "starts_at" in patch || "interval_hours" in patch;
        Object.assign(m, patch);
        schedule(m, reschedule);
        state.calls.push(`PATCH medications ${Object.keys(patch).join(",")}`);
        return send(res, 204);
      }
      if (req.method === "DELETE") {
        state.meds = state.meds.filter((x) => x.id !== eq("id"));
        state.logs = state.logs.filter((l) => l.medication_id !== eq("id"));
        return send(res, 204);
      }
    }
    if (p === "/rest/v1/profiles") {
      if (req.method === "GET" && state.failProfileOnce) {
        state.failProfileOnce = false;
        return send(res, 500, { code: "XX000", message: "falha simulada" });
      }
      if (req.method === "GET") return one ? send(res, 200, state.profile) : send(res, 200, [state.profile]);
      const patch = JSON.parse(raw);
      Object.assign(state.profile, patch);
      state.calls.push(`PATCH profiles ${Object.keys(patch).join(",")}`);
      return send(res, 204);
    }
    if (p === "/rest/v1/rpc/register_push_subscription") {
      const b = JSON.parse(raw);
      state.subs = state.subs.filter((s) => s.endpoint !== b.p_endpoint);
      state.subs.push({ endpoint: b.p_endpoint, p256dh: b.p_p256dh, auth: b.p_auth, user_agent: b.p_user_agent });
      return send(res, 204);
    }
    if (p === "/rest/v1/push_subscriptions" && req.method === "DELETE") {
      const endpoint = url.searchParams.get("endpoint").replace(/^eq\./, "");
      state.subs = state.subs.filter((s) => s.endpoint !== endpoint);
      state.calls.push("DELETE push_subscriptions");
      return send(res, 204);
    }
    // Agenda (consultas e exames).
    if (p === "/rest/v1/appointments") {
      state.appointments ??= [];
      const id = url.searchParams.get("id")?.replace(/^eq\./, "");
      if (req.method === "GET") {
        const rows = state.appointments.filter((a) => !id || a.id === id).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
        return one ? (rows[0] ? send(res, 200, rows[0]) : send(res, 200, null)) : send(res, 200, rows);
      }
      if (req.method === "POST") {
        const b = JSON.parse(raw);
        const row = { id: crypto.randomUUID(), kind: "consultation", location: null, notes: null, questions: null, record_id: null, remind: true, ...b };
        state.appointments.push(row);
        state.calls.push("POST appointments");
        return send(res, 201, one ? row : [row]);
      }
      if (req.method === "PATCH") {
        const row = state.appointments.find((a) => a.id === id);
        if (!row) return send(res, 406, { code: "PGRST116" });
        const patch = JSON.parse(raw);
        Object.assign(row, patch);
        state.calls.push(`PATCH appointments ${Object.keys(patch).join(",")}`);
        return one ? send(res, 200, row) : (req.headers.prefer || "").includes("return=representation") ? send(res, 200, [row]) : send(res, 204);
      }
      if (req.method === "DELETE") {
        state.appointments = state.appointments.filter((a) => a.id !== id);
        state.calls.push("DELETE appointments");
        return send(res, 204);
      }
    }
    // Medições de pressão.
    if (p === "/rest/v1/bp_readings") {
      state.bp ??= [];
      if (req.method === "GET") {
        const gte = url.searchParams.get("measured_at")?.replace(/^gte\./, "");
        const rows = state.bp
          .filter((r) => !gte || Date.parse(r.measured_at) >= Date.parse(gte))
          .sort((a, b) => b.measured_at.localeCompare(a.measured_at));
        return send(res, 200, rows);
      }
      if (req.method === "POST") {
        const b = JSON.parse(raw);
        if (!(b.systolic > b.diastolic)) return send(res, 400, { code: "23514", message: "check" });
        const row = { id: crypto.randomUUID(), pulse: null, note: null, ...b, measured_at: new Date(b.measured_at).toISOString() };
        state.bp.push(row);
        state.calls.push("POST bp_readings");
        return send(res, 201, one ? row : [row]);
      }
      if (req.method === "DELETE") {
        const id = url.searchParams.get("id")?.replace(/^eq\./, "");
        state.bp = state.bp.filter((r) => r.id !== id);
        state.calls.push("DELETE bp_readings");
        return send(res, 204);
      }
    }
    // "Perguntar à IA": perguntas favoritas e histórico (filtro por scope, insert com return=representation).
    if (p === "/rest/v1/ai_saved_questions" || p === "/rest/v1/ai_analyses") {
      const table = p.endsWith("ai_analyses") ? "aiAnalyses" : "aiQuestions";
      const eq = (k) => url.searchParams.get(k)?.replace(/^eq\./, "");
      state[table] ??= [];
      if (req.method === "GET") {
        let rows = state[table].filter((r) => !eq("scope") || r.scope === eq("scope"));
        if (eq("question")) rows = rows.filter((r) => r.question === eq("question"));
        if (table === "aiAnalyses") rows = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
        return one ? (rows[0] ? send(res, 200, rows[0]) : send(res, 200, null)) : send(res, 200, rows);
      }
      if (req.method === "POST") {
        const b = JSON.parse(raw);
        if (table === "aiQuestions" && state[table].some((r) => r.scope === b.scope && r.question === b.question)) {
          return send(res, 409, { code: "23505", message: "duplicate key" });
        }
        const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...b };
        state[table].push(row);
        state.calls.push(`POST ${table}`);
        return send(res, 201, one ? row : [row]);
      }
      if (req.method === "DELETE") {
        state[table] = state[table].filter((r) => r.id !== eq("id"));
        state.calls.push(`DELETE ${table}`);
        return send(res, 204);
      }
    }
    if (p === "/functions/v1/analisar" && req.method === "POST") {
      const b = JSON.parse(raw);
      if (b.ia) {
        // "Testar a IA" (Ajustes → IA): resposta de cada IA vem de state.aiTestReply.
        (state.aiTests ??= []).push(b.ia);
        const r = state.aiTestReply?.[b.ia] ?? { ok: true, ms: 1500, modelo: "modelo-e2e", titulo: "Cefaleia leve", resumo: "Dor de cabeça há 2 dias" };
        return send(res, 200, { ia: b.ia, ...r });
      }
      state.analyses.push(b);
      return send(res, 200, {
        answer: ["Resumo de teste:", "- Você registrou as doses em dia.", "- Converse com seu médico na próxima consulta."].join("\n"),
        provider: "gemini",
      });
    }
    if (p === "/functions/v1/ler-pressao" && req.method === "POST") {
      // Foto do aparelho de pressão: a resposta vem de state.bpPhotoReply (o teste escolhe).
      const b = JSON.parse(raw);
      (state.bpPhotos ??= []).push({ mime: b.mime, size: b.image?.length ?? 0, base64: /^[A-Za-z0-9+/]+={0,2}$/.test(b.image ?? "") });
      return send(res, 200, { reading: state.bpPhotoReply ?? null, provider: "gemini" });
    }
    if (p === "/functions/v1/ler-exame" && req.method === "POST") {
      // "Preencher com a IA" no cadastro do exame: resposta de state.examAiReply.
      const b = JSON.parse(raw);
      // Duas partes: "ficha" (registrada em state.examAi) e "texto" (state.examAiText, só o Markdown).
      const sentFiles = (b.files ?? []).map((f) => ({ mime: f.mime, size: f.data?.length ?? 0, base64: /^[A-Za-z0-9+/]+={0,2}$/.test(f.data ?? "") }));
      const r = state.examAiReply ?? null;
      if (b.texto) (state.examAiPasted ??= []).push({ parte: b.parte, texto: b.texto, files: (b.files ?? []).length });
      // Reserva do PDF (texto tirado no aparelho + páginas escaneadas como fotos).
      if (b.reserva) (state.examAiBackup ??= []).push({ parte: b.parte, texto: b.reserva.texto ?? "", fotos: (b.reserva.fotos ?? []).length });
      if (b.parte === "texto") {
        (state.examAiText ??= []).push(sentFiles);
        const reply = () => send(res, 200, { reading: r && { ...r, title: "Exame", summary: null, highlights: [], kind: "other", exam_date: null, place: null }, provider: "gemini" });
        // state.examAiTextDelay: a transcrição demora (como no Gemini de verdade).
        if (state.examAiTextDelay) return void setTimeout(reply, state.examAiTextDelay);
        return reply();
      }
      (state.examAi ??= []).push(sentFiles);
      return send(res, 200, { reading: r && (b.parte === "ficha" ? { ...r, markdown: null } : r), provider: "gemini" });
    }
    if (p === "/functions/v1/testar-notificacao") {
      return state.subs.length
        ? send(res, 200, { sent: state.subs.length, removed: 0 })
        : send(res, 404, { error: "Nenhum aparelho com notificações ativadas." });
    }
    if (p === "/rest/v1/medication_logs") {
      if (req.method === "GET") {
        const mid = url.searchParams.get("medication_id")?.replace("eq.", "");
        const since = url.searchParams.get("scheduled_for")?.replace("gte.", "");
        state.calls.push(`GET medication_logs ${mid ? "remedio" : "relatorio"}`);
        const rows = state.logs.filter((l) => (!mid || l.medication_id === mid) && (!since || Date.parse(l.scheduled_for) >= Date.parse(since)));
        return send(res, 200, rows.sort((a, b) => b.scheduled_for.localeCompare(a.scheduled_for)));
      }
      const log = { id: crypto.randomUUID(), ...JSON.parse(raw) };
      // unique (medication_id, scheduled_for)
      if (state.logs.some((l) => l.medication_id === log.medication_id && Date.parse(l.scheduled_for) === Date.parse(log.scheduled_for))) {
        return send(res, 409, { code: "23505", message: "duplicate key value violates unique constraint" });
      }
      state.logs.push(log);
      advance(log);
      return send(res, 201);
    }
    if (p.startsWith("/storage/v1/object/sign/audio/")) {
      if (req.method === "POST") return send(res, 200, { signedURL: `${p.replace("/storage/v1", "")}?token=t` });
      const key = decodeURIComponent(p.replace("/storage/v1/object/sign/audio/", ""));
      const f = state.uploads[key];
      return f ? send(res, 200, f.data, { "Content-Type": f.type }) : send(res, 404, {});
    }
    if (p.startsWith("/storage/v1/object/audio/") && req.method === "POST") {
      const key = decodeURIComponent(p.replace("/storage/v1/object/audio/", ""));
      if (state.uploads[key]) return send(res, 400, { statusCode: "409", error: "Duplicate", message: "The resource already exists" });
      state.uploads[key] = { data: raw, type: req.headers["content-type"], size: raw.length };
      return send(res, 200, { Key: `audio/${key}`, Id: crypto.randomUUID() });
    }
    if (p === "/storage/v1/object/audio" && req.method === "DELETE") return send(res, 200, []);
    // Exames: arquivos no bucket "exames" (bytes reais do multipart, para conferir no download).
    if (p.startsWith("/storage/v1/object/sign/exames/")) {
      if (req.method === "POST") return send(res, 200, { signedURL: `${p.replace("/storage/v1", "")}?token=t` });
      const f = (state.examFiles ??= {})[decodeURIComponent(p.replace("/storage/v1/object/sign/exames/", ""))];
      return f ? send(res, 200, f.data, { "Content-Type": f.type }) : send(res, 404, {});
    }
    if (p.startsWith("/storage/v1/object/exames/")) {
      state.examFiles ??= {};
      const key = decodeURIComponent(p.replace("/storage/v1/object/exames/", ""));
      if (req.method === "POST") {
        if (!key.startsWith(`${state.profile.id}/`)) return send(res, 403, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" });
        state.examFiles[key] = fileFromUpload(raw, req.headers["content-type"]);
        return send(res, 200, { Key: `exames/${key}`, Id: crypto.randomUUID() });
      }
      if (req.method === "GET") {
        const f = state.examFiles[key];
        return f ? send(res, 200, f.data, { "Content-Type": f.type }) : send(res, 404, { statusCode: "404", error: "not_found", message: "Object not found" });
      }
    }
    if (p === "/storage/v1/object/exames" && req.method === "DELETE") {
      const { prefixes = [] } = JSON.parse(raw);
      for (const k of prefixes) delete (state.examFiles ??= {})[k];
      (state.examRemoved ??= []).push(...prefixes);
      return send(res, 200, prefixes.map((name) => ({ name })));
    }
    if (p === "/rest/v1/exams") {
      state.exams ??= [];
      const idParam = url.searchParams.get("id") ?? "";
      const ids = idParam.startsWith("in.(") ? idParam.slice(4, -1).split(",") : null;
      const id = ids ? undefined : idParam.replace(/^eq\./, "") || undefined;
      if (req.method === "GET") {
        if (ids) state.calls.push(`GET exams in ${ids.length}`);
        const rows = state.exams.filter((e) => (!id || e.id === id) && (!ids || ids.includes(e.id))).sort((a, b) => b.exam_date.localeCompare(a.exam_date));
        return one ? send(res, 200, rows[0] ?? null) : send(res, 200, rows);
      }
      if (req.method === "POST") {
        const b = JSON.parse(raw);
        if ((!b.files?.length && !b.content_md?.trim()) || (b.files ?? []).some((f) => !f.path.startsWith(`${state.profile.id}/`))) return send(res, 400, { code: "23514", message: "check" });
        const row = { kind: "lab", place: null, notes: null, created_at: new Date().toISOString(), ...b };
        state.exams.push(row);
        state.calls.push("POST exams");
        return send(res, 201, one ? row : [row]);
      }
      if (req.method === "PATCH") {
        const row = state.exams.find((e) => e.id === id);
        if (!row) return send(res, 406, { code: "PGRST116" });
        Object.assign(row, JSON.parse(raw));
        state.calls.push("PATCH exams");
        return send(res, 200, one ? row : [row]);
      }
      if (req.method === "DELETE") {
        state.exams = state.exams.filter((e) => e.id !== id);
        state.calls.push("DELETE exams");
        return send(res, 204);
      }
    }
    if (p === "/functions/v1/processar-registro") {
      const { recordId } = JSON.parse(raw);
      const r = state.records.find((x) => x.id === recordId);
      if (!r) return send(res, 409, { error: "Registro não encontrado ou já em processamento." });
      // Registro escrito à mão (sem áudio): a "IA" lê o texto.
      if (!r.audio_path) {
        state.calls.push("IA texto");
        Object.assign(r, {
          status: "ready", title: "Dor de cabeça leve", category: "symptom", severity: "routine",
          chief_complaint: "Dor de cabeça há dois dias.", history: "", observations: "", plan: "Hidratação e repouso.",
          icd10_codes: [{ code: "R51", description: "Cefaleia" }], alert_signs: [], ai_provider: "gemini", processed_at: new Date().toISOString(),
        });
        return send(res, 200, { recordId, provider: "gemini", severity: "routine", medicationsCreated: 0, medicationsNeedingReview: [] });
      }
      Object.assign(r, {
        status: "ready", title: "Dor no peito ao subir escadas", category: "symptom", severity: "critical",
        chief_complaint: "Dor no peito em aperto há 2 dias, pior ao esforço.", history: "Hipertenso, usa losartana.", observations: "",
        plan: "Procurar pronto-socorro hoje.", transcript: "Estou com dor no peito...",
        icd10_codes: [{ code: "R07.4", description: "Dor torácica, não especificada" }], alert_signs: ["dor torácica aos esforços"],
        follow_up_in_days: 7, follow_up_date: "2026-11-25", ai_provider: "gemini", processed_at: new Date().toISOString(),
      });
      state.meds.push(schedule({
        id: crypto.randomUUID(), record_id: recordId, name: "Losartana", dosage: "50 mg", instructions: null, interval_hours: 24,
        duration_days: null, starts_at: new Date().toISOString(), ends_at: null, next_dose_at: null, source: "ai", is_active: true,
        notifications_enabled: false,
      }, true));
      return send(res, 200, {
        recordId, provider: "gemini", severity: "critical", medicationsCreated: 1,
        medicationsNeedingReview: [{ name: "Omeprazol", dosage: "20 mg", interval_hours: null, duration_days: null, start_time: null, instructions: null }],
      });
    }
    send(res, 404, { message: `mock sem rota ${req.method} ${p}` });
  }).listen(port, "127.0.0.1", ok));
}

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png",
  ".webmanifest": "application/manifest+json", ".txt": "text/plain", ".woff2": "font/woff2", ".ico": "image/x-icon",
};
export function startStatic(dir, port) {
  return new Promise((ok) => http.createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    try {
      const data = await readFile(join(dir, p));
      res.writeHead(200, { "Content-Type": TYPES[extname(p)] || "application/octet-stream" });
      res.end(data);
    } catch {
      try {
        const d = await readFile(join(dir, p, "index.html"));
        res.writeHead(200, { "Content-Type": TYPES[".html"] });
        res.end(d);
      } catch {
        res.writeHead(404);
        res.end("404");
      }
    }
  }).listen(port, ok)); // todas as interfaces (IPv4 e IPv6): o teste usa "localhost"
}
