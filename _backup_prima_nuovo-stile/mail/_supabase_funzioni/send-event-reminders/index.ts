import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { L, Lang, langsOf, groupByLang, dayLabel, sendPushToAccounts } from "./i18n.ts";

/* Promemoria "domani c'è [evento]" (Fil, 2026-07-21): chiamata da pg_cron
   (verify_jwt true, il cron passa la chiave anon).
   2026-10-04: promemoria del giorno prima a TRE gruppi (ci sono / non hanno
   risposto, con pulsanti / forse, con pulsanti). Chi ha detto no: niente.
   2026-10-03: PRIMA dei promemoria, chiusura automatica del voto (scadenza
   = voteDeadline, regola 2026-10-05; cron "votes" ogni 10 minuti):
   leader unico con almeno un sì -> confermato + "✅ Si fa!"; pareggio o
   nessun sì -> push solo all'organizzatore, una volta. Mai annullato da solo.
   2026-10-07: ogni push nella lingua di chi la riceve (accounts.lang).
   2026-10-26: Forse sollecitato 2 giorni prima (sendMaybeReminders) e
   "È andata?" all'organizzatore il giorno dopo (mode "outcome").
   2026-11-01: promemoria "cosa portare" 4 ore prima (mode "votes", ogni 10
   minuti) e riepilogo dei conti la mattina dopo (mode "outcome"). */
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function romeISO(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}
function addDaysISO(iso: string, days: number): string {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function tomorrowISOInRome(): string { return addDaysISO(romeISO(new Date()), 1); }

/* Ora locale di Roma -> istante vero (gestisce ora legale/solare). */
function romeOffsetMin(d: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Rome", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(d);
  const g = (t: string) => Number((parts.find((p) => p.type === t) || { value: "0" }).value);
  const asUTC = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second"));
  return Math.round((asUTC - d.getTime()) / 60000);
}
function romeLocal(iso: string, hh: number, mm: number): Date {
  const guess = Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10), hh, mm);
  const off = romeOffsetMin(new Date(guess));
  return new Date(guess - off * 60000);
}
/* Scadenza del voto (Fil, 2026-10-05) — IDENTICA a computeVoteDeadline in data.js. */
function voteDeadline(firstISO: string, createdAt: string | null, voteOpenedAt: string | null, eventTime: string | null): Date {
  const normal = romeLocal(addDaysISO(firstISO, -2), 9, 0);
  const tc = createdAt ? new Date(createdAt).getTime() : NaN;
  const to = voteOpenedAt ? new Date(voteOpenedAt).getTime() : NaN;
  const refMs = isNaN(to) ? tc : (isNaN(tc) ? to : Math.max(tc, to));
  if (isNaN(refMs) || refMs < normal.getTime()) return normal;
  const refISO = romeISO(new Date(refMs));
  let deadline: Date;
  if (refISO >= firstISO) {
    deadline = romeLocal(addDaysISO(refISO, 1), 0, 0);
  } else {
    const t = eventTime ? String(eventTime).slice(0, 5) : "00:00";
    deadline = new Date(romeLocal(firstISO, +t.slice(0, 2), +t.slice(3, 5)).getTime() - 2 * 3600 * 1000);
  }
  const minimum = refMs + 2 * 3600 * 1000;
  return deadline.getTime() < minimum ? new Date(minimum) : deadline;
}

function whenLabel(iso: string, eventTime: string | null, lang: Lang): string {
  return dayLabel(iso, lang) + (eventTime ? L(lang, " alle ", " at ") + String(eventTime).slice(0, 5) : "");
}

/* Push con testi per lingua: build(lang) -> payload. */
async function pushI18n(admin: any, ids: string[], build: (lang: Lang) => Record<string, unknown>): Promise<number> {
  if (!ids.length) return 0;
  const g = groupByLang(ids, await langsOf(admin, ids));
  let n = 0;
  for (const lang of ["it", "en"] as Lang[]) {
    if (g[lang].length) n += await sendPushToAccounts(admin, g[lang], { ...build(lang), lang });
  }
  return n;
}

/* Chiusura automatica del voto, vedi commento in testa. */
async function closeDueVotes(admin: any, siteUrl: string): Promise<{ confirmed: number; askedOrganizer: number }> {
  const today = romeISO(new Date());
  let confirmed = 0;
  let askedOrganizer = 0;

  const { data: openEvents } = await admin.from("events")
    .select("id, name, created_by, created_by_account_id, created_at, vote_opened_at, event_time, location_address, confirmed_location_option_id, vote_close_notified_at, manually_cancelled")
    .is("confirmed_date_option_id", null)
    .is("cancelled_at", null);

  for (const event of (openEvents || [])) {
    if (event.manually_cancelled) continue;
    const [{ data: dateOpts }, { data: invitees }, { data: participants }, { data: locOpts }] = await Promise.all([
      admin.from("date_options").select("id, date_iso").eq("event_id", event.id),
      admin.from("event_invitees").select("name, account_id").eq("event_id", event.id),
      admin.from("participants").select("name, account_id, available_date_option_ids, available_location_option_ids, maybe").eq("event_id", event.id),
      admin.from("location_options").select("id, address").eq("event_id", event.id)
    ]);

    const allOpts = (dateOpts || []).map((d: any) => ({ id: d.id, iso: String(d.date_iso) })).sort((a: any, b: any) => a.iso < b.iso ? -1 : 1);
    if (allOpts.length < 2) continue;
    // 2026-10-05: si salta solo se TUTTE le date sono passate.
    if (allOpts[allOpts.length - 1].iso < today) continue;
    const opts = allOpts.filter((o: any) => o.iso >= today);
    const deadline = voteDeadline(allOpts[0].iso, event.created_at, event.vote_opened_at, event.event_time || null);

    const organizerLower = String(event.created_by || "").trim().toLowerCase();
    const parts = (participants || []);
    const nonOrg = parts.filter((p: any) => String(p.name || "").trim().toLowerCase() !== organizerLower);
    const totalInvited = (invitees || []).length;
    const allResponded = totalInvited > 0 && nonOrg.length >= totalInvited;
    if (!allResponded && Date.now() < deadline.getTime()) continue;

    const optIds = opts.map((o: any) => o.id);
    const activeNonOrg = nonOrg.filter((p: any) => (p.available_date_option_ids || []).some((id: string) => optIds.indexOf(id) !== -1)).length;
    const counts = opts.map((o: any) => parts.filter((p: any) => (p.available_date_option_ids || []).indexOf(o.id) !== -1).length);
    const max = Math.max(...counts);
    const leaders = opts.filter((_o: any, i: number) => counts[i] === max);
    const eventUrl = siteUrl + "/evento.html?id=" + encodeURIComponent(event.id);

    if (activeNonOrg > 0 && leaders.length === 1) {
      const winner = leaders[0];
      const update: any = { confirmed_date_option_id: winner.id };
      let locationText = "";
      const lopts = locOpts || [];
      if (lopts.length > 1 && !event.confirmed_location_option_id) {
        const lcounts = lopts.map((l: any) => parts.filter((p: any) => (p.available_location_option_ids || []).indexOf(l.id) !== -1).length);
        const lmax = Math.max(...lcounts);
        const lleaders = lopts.filter((_l: any, i: number) => lcounts[i] === lmax);
        if (lmax > 0 && lleaders.length === 1) {
          update.confirmed_location_option_id = lleaders[0].id;
          locationText = String(lleaders[0].address || "");
        }
      } else if (lopts.length === 1) {
        locationText = String(lopts[0].address || "");
      } else if (lopts.length > 1 && event.confirmed_location_option_id) {
        const c = lopts.find((l: any) => l.id === event.confirmed_location_option_id);
        locationText = c ? String(c.address || "") : "";
      } else {
        locationText = event.location_address ? String(event.location_address) : "";
      }

      const { error: updErr } = await admin.from("events").update(update).eq("id", event.id).is("confirmed_date_option_id", null);
      if (updErr) continue;
      confirmed++;

      // Chi aveva votato SOLO altre date -> messaggio suo; chi aveva detto no a tutto -> niente.
      const notMineIds = new Set(parts
        .filter((p: any) => p.account_id && p.account_id !== event.created_by_account_id
          && (p.available_date_option_ids || []).length > 0
          && (p.available_date_option_ids || []).indexOf(winner.id) === -1)
        .map((p: any) => p.account_id));
      const saidNoIds = new Set(parts.filter((p: any) => p.account_id && !p.maybe && (p.available_date_option_ids || []).length === 0).map((p: any) => p.account_id));
      const accountIds: string[] = Array.from(new Set(
        (invitees || []).map((i: any) => i.account_id).filter(Boolean).concat(event.created_by_account_id ? [event.created_by_account_id] : [])
      )).filter((id: any) => !notMineIds.has(id) && !saidNoIds.has(id)) as string[];

      await pushI18n(admin, accountIds, (lang) => {
        const lines = ["📅 " + whenLabel(winner.iso, event.event_time || null, lang)];
        if (locationText) lines.push("📍 " + locationText);
        lines.push(L(lang, "👉 Apri per vedere chi viene", "👉 Open to see who's coming"));
        return { title: L(lang, "✅ Si fa! ", "✅ It's on! ") + event.name, body: lines.join("\n"), url: eventUrl };
      });
      if (notMineIds.size) {
        await pushI18n(admin, Array.from(notMineIds) as string[], (lang) => ({
          title: "📅 " + event.name + L(lang, ": scelta ", ": chosen date ") + whenLabel(winner.iso, null, lang),
          body: L(lang, "Quel giorno non c'eri: l'abbiamo messo tra i tuoi annullati.\n👉 Se invece riesci a esserci, apri e rispondi",
            "You weren't free that day: we've moved it to your cancelled events.\n👉 If you can make it after all, open it and reply"),
          url: eventUrl
        }));
      }
    } else if (!event.vote_close_notified_at && event.created_by_account_id) {
      const noVotes = activeNonOrg === 0;
      await pushI18n(admin, [event.created_by_account_id], (lang) => ({
        title: "🗳️ " + event.name + L(lang, " — scegli tu la data", " — you choose the date"),
        body: noVotes
          ? L(lang, "Nessun invitato ha indicato una data.\n👉 Scegline una tu, oppure annulla l'evento.", "No guest picked a date.\n👉 Choose one yourself, or cancel the event.")
          : L(lang, "Pareggio tra " + leaders.length + " date.\n👉 Scegli tu quella giusta.", "It's a tie between " + leaders.length + " dates.\n👉 You pick the right one."),
        url: eventUrl
      }));
      await admin.from("events").update({ vote_close_notified_at: new Date().toISOString() }).eq("id", event.id);
      askedOrganizer++;
    }
  }
  return { confirmed, askedOrganizer };
}

async function resolveLocationText(admin: any, event: any): Promise<string> {
  const { data: locOpts } = await admin.from("location_options").select("id, address").eq("event_id", event.id);
  const opts = locOpts || [];
  if (opts.length > 1) {
    const conf = event.confirmed_location_option_id ? opts.find((o: any) => o.id === event.confirmed_location_option_id) : null;
    return conf && conf.address ? String(conf.address) : "";
  }
  if (opts.length === 1 && opts[0].address) return String(opts[0].address);
  return event.location_address ? String(event.location_address) : "";
}

/* Data singola NON confermata dove hanno risposto tutti gli invitati e nessuno
   (a parte chi organizza) ci sarà: l'app la considera annullata (allSaidNo in
   computeEventStatus, data.js), quindi niente promemoria né "si è svolto?"
   (bug 2026-12-02: la notifica apriva un evento annullato senza Sì/No). */
async function singleDateAllSaidNo(admin: any, ev: any, optionId: string): Promise<boolean> {
  const [{ data: parts }, { data: invitees }, { data: full }] = await Promise.all([
    admin.from("participants").select("name, available_date_option_ids").eq("event_id", ev.id),
    admin.from("event_invitees").select("name").eq("event_id", ev.id),
    admin.from("events").select("created_by").eq("id", ev.id).maybeSingle()
  ]);
  const org = String((full && full.created_by) || "").trim().toLowerCase();
  const nonOrg = (parts || []).filter((p: any) => String(p.name || "").trim().toLowerCase() !== org);
  const active = nonOrg.filter((p: any) => (p.available_date_option_ids || []).indexOf(optionId) !== -1).length;
  return nonOrg.length >= (invitees || []).length && active === 0;
}

/* Promemoria del giorno prima a presenti / chi non ha risposto / forse. */
async function sendDayBeforeReminders(admin: any, event: any, optionId: string, siteUrl: string): Promise<{ yes: number; pending: number; maybe: number }> {
  const [{ data: full }, { data: participants }, { data: invitees }] = await Promise.all([
    admin.from("events").select("id, name, created_by, created_by_account_id, event_time, location_address, confirmed_location_option_id").eq("id", event.id).maybeSingle(),
    admin.from("participants").select("name, account_id, available_date_option_ids, maybe").eq("event_id", event.id),
    admin.from("event_invitees").select("name, account_id").eq("event_id", event.id)
  ]);
  const ev = full || event;
  const parts = participants || [];
  const organizerLower = String(ev.created_by || "").trim().toLowerCase();

  const yesIds: string[] = Array.from(new Set(parts.filter((p: any) => p.account_id && (p.available_date_option_ids || []).indexOf(optionId) !== -1).map((p: any) => p.account_id)));
  const maybeIds: string[] = Array.from(new Set(parts.filter((p: any) => p.account_id && p.maybe && (p.available_date_option_ids || []).length === 0).map((p: any) => p.account_id)));
  const respondedAccounts = new Set(parts.map((p: any) => p.account_id).filter(Boolean));
  const respondedNames = new Set(parts.map((p: any) => String(p.name || "").trim().toLowerCase()).filter(Boolean));
  const pendingIds: string[] = Array.from(new Set((invitees || []).filter((inv: any) => {
    if (!inv.account_id) return false;
    if (inv.account_id === ev.created_by_account_id) return false;
    const lower = String(inv.name || "").trim().toLowerCase();
    if (lower && lower === organizerLower) return false;
    if (respondedAccounts.has(inv.account_id)) return false;
    if (lower && respondedNames.has(lower)) return false;
    return true;
  }).map((inv: any) => inv.account_id)));

  const url = siteUrl + "/evento.html?id=" + encodeURIComponent(ev.id);
  const time = ev.event_time ? String(ev.event_time).slice(0, 5) : "";
  const loc = await resolveLocationText(admin, ev);
  const whenLine = (lang: Lang) => L(lang, "Domani", "Tomorrow") + (time ? L(lang, " alle ", " at ") + time : "");
  const locLine = loc ? "📍 " + loc : "";

  await pushI18n(admin, yesIds, (lang) => ({
    title: L(lang, "📅 Domani: ", "📅 Tomorrow: ") + ev.name,
    body: [whenLine(lang) + L(lang, " · ci sei! 🎉", " · you're in! 🎉"), locLine, L(lang, "👉 Apri per vedere chi viene", "👉 Open to see who's coming")].filter(Boolean).join("\n"),
    url
  }));
  await pushI18n(admin, pendingIds, (lang) => ({
    title: L(lang, "⏳ Domani c'è ", "⏳ Tomorrow: ") + ev.name,
    body: [whenLine(lang) + L(lang, " · non hai ancora risposto", " · you haven't replied yet"), locLine, L(lang, "👉 Ci sei? Rispondi in un tap", "👉 Are you in? Reply in one tap")].filter(Boolean).join("\n"),
    url, rsvp: true
  }));
  // Forse: niente più promemoria il giorno prima (Fil, 2026-10-26: basta
  // quello di 2 giorni prima, vedi sendMaybeReminders).
  return { yes: yesIds.length, pending: pendingIds.length, maybe: maybeIds.length };
}

/* Forse, 2 giorni prima (Fil, 2026-10-26: "il giorno prima è troppo
   tardi"): chi ha risposto Forse riceve un sollecito a decidersi, con i
   pulsanti. Eventi confermati (o a data singola) con la data dopodomani.
   Una volta sola per evento (events.maybe_reminder_sent_at). */
async function sendMaybeReminders(admin: any, siteUrl: string): Promise<number> {
  const target = addDaysISO(romeISO(new Date()), 2);
  const { data: opts } = await admin.from("date_options").select("id, event_id").eq("date_iso", target);
  if (!opts || !opts.length) return 0;
  const eventIds = Array.from(new Set(opts.map((o: any) => o.event_id)));
  const { data: events } = await admin.from("events")
    .select("id, name, event_time, confirmed_date_option_id, location_address, confirmed_location_option_id, manually_cancelled")
    .in("id", eventIds).is("cancelled_at", null).is("maybe_reminder_sent_at", null);
  let sent = 0;
  for (const ev of (events || [])) {
    if (ev.manually_cancelled) continue;
    let optionId = ev.confirmed_date_option_id;
    if (optionId) {
      if (!opts.some((o: any) => o.id === optionId)) continue; // confermato su un'altra data
    } else {
      const { data: allOpts } = await admin.from("date_options").select("id").eq("event_id", ev.id);
      if ((allOpts || []).length !== 1) continue; // più date ancora da votare: il Forse non esiste
      optionId = allOpts[0].id;
    }
    const { data: claimed } = await admin.from("events").update({ maybe_reminder_sent_at: new Date().toISOString() })
      .eq("id", ev.id).is("maybe_reminder_sent_at", null).select("id");
    if (!claimed || !claimed.length) continue;
    const { data: parts } = await admin.from("participants").select("account_id, available_date_option_ids, maybe").eq("event_id", ev.id);
    const maybeIds: string[] = Array.from(new Set((parts || [])
      .filter((p: any) => p.account_id && p.maybe && (p.available_date_option_ids || []).length === 0)
      .map((p: any) => p.account_id)));
    if (!maybeIds.length) continue;
    const loc = await resolveLocationText(admin, ev);
    const time = ev.event_time ? String(ev.event_time).slice(0, 5) : "";
    const url = siteUrl + "/evento.html?id=" + encodeURIComponent(ev.id);
    sent += await pushI18n(admin, maybeIds, (lang) => ({
      title: L(lang, "🤔 Hai detto forse: ", "🤔 You said maybe: ") + ev.name,
      body: [L(lang, "Dopodomani", "The day after tomorrow") + (time ? L(lang, " alle ", " at ") + time : "") + " · " + dayLabel(target, lang),
        loc ? "📍 " + loc : "",
        L(lang, "👉 Ci sei? Rispondi in un tap, così chi organizza si regola", "👉 Are you in? Reply in one tap so the organiser can plan")].filter(Boolean).join("\n"),
      url, rsvp: true, tag: "maybe|" + ev.id
    }));
  }
  return sent;
}

/* "È andata?" (Fil, 2026-10-26): il giorno dopo l'evento, solo a chi
   organizza, una volta (events.outcome_asked_at). Risponde Sì/No dalla
   notifica (Android, pulsanti outcome) o dalla pagina evento: Sì =
   took_place true, No = annullato (senza avvisare nessuno). Cron
   "ask-event-outcome" alle 9 UTC con {"mode":"outcome"}. */
async function askOutcomes(admin: any, siteUrl: string): Promise<number> {
  // 2026-11-01 (Fil: "non mi sono arrivate"): se la push non parte (es. app
  // appena reinstallata, nessun telefono registrato) si riprova le mattine
  // dopo, fino a 3 giorni dall'evento. Prima si segnava "chiesto" comunque.
  const today = romeISO(new Date());
  const days = [addDaysISO(today, -1), addDaysISO(today, -2), addDaysISO(today, -3)];
  const lastDay = days[2];
  const { data: opts } = await admin.from("date_options").select("id, event_id, date_iso").in("date_iso", days);
  if (!opts || !opts.length) return 0;
  const eventIds = Array.from(new Set(opts.map((o: any) => o.event_id)));
  const { data: events } = await admin.from("events")
    .select("id, name, created_by_account_id, confirmed_date_option_id, manually_cancelled")
    .in("id", eventIds).is("cancelled_at", null).is("took_place", null).is("outcome_asked_at", null)
    .not("created_by_account_id", "is", null);
  let asked = 0;
  for (const ev of (events || [])) {
    if (ev.manually_cancelled) continue;
    let opt: any = null;
    if (ev.confirmed_date_option_id) {
      opt = opts.find((o: any) => o.id === ev.confirmed_date_option_id);
      if (!opt) continue;
    } else {
      const { data: allOpts } = await admin.from("date_options").select("id").eq("event_id", ev.id);
      if ((allOpts || []).length !== 1) continue;
      opt = opts.find((o: any) => o.event_id === ev.id);
      if (!opt) continue;
      if (await singleDateAllSaidNo(admin, ev, opt.id)) continue;
    }
    const { data: claimed } = await admin.from("events").update({ outcome_asked_at: new Date().toISOString() })
      .eq("id", ev.id).is("outcome_asked_at", null).select("id");
    if (!claimed || !claimed.length) continue;
    const url = siteUrl + "/evento.html?id=" + encodeURIComponent(ev.id);
    const when = String(opt.date_iso) === days[0];
    const n = await pushI18n(admin, [ev.created_by_account_id], (lang) => ({
      title: L(lang, "🎉 Com'è andata? ", "🎉 How did it go? ") + ev.name,
      body: when
        ? L(lang, "Ieri c'era il tuo evento: si è svolto?\n👉 Rispondi in un tap", "Your event was yesterday: did it happen?\n👉 Reply in one tap")
        : L(lang, "Qualche giorno fa c'era il tuo evento: si è svolto?\n👉 Rispondi in un tap", "Your event was a few days ago: did it happen?\n👉 Reply in one tap"),
      url, outcome: true, tag: "outcome|" + ev.id
    }));
    if (n) asked++;
    else if (String(opt.date_iso) !== lastDay) {
      // nessun telefono raggiunto: si riprova domattina
      await admin.from("events").update({ outcome_asked_at: null }).eq("id", ev.id);
    }
  }
  return asked;
}

/* ---------- Spese e chi porta cosa (Fil, 2026-11-01) ---------- */
function euro(n: number, lang: Lang): string {
  const v = Math.round(n * 100) / 100;
  return lang === "en" ? "€" + v.toFixed(2) : v.toFixed(2).replace(".", ",") + " €";
}

/* Data (e opzione) dell'evento: confermata, o l'unica data. null se ancora da votare. */
async function eventDateISO(admin: any, ev: any): Promise<string | null> {
  const { data: opts } = await admin.from("date_options").select("id, date_iso").eq("event_id", ev.id);
  const list = opts || [];
  if (ev.confirmed_date_option_id) {
    const o = list.find((x: any) => x.id === ev.confirmed_date_option_id);
    return o ? String(o.date_iso) : null;
  }
  return list.length === 1 ? String(list[0].date_iso) : null;
}

/* Promemoria "cosa portare": 4 ore prima dell'inizio; senza orario alle 10
   del giorno stesso. A chi ha preso almeno una voce, una volta per evento
   (events.items_reminder_sent_at). Gira col cron ogni 10 minuti. */
async function sendItemReminders(admin: any, siteUrl: string): Promise<number> {
  const today = romeISO(new Date());
  const tomorrow = addDaysISO(today, 1);
  const { data: opts } = await admin.from("date_options").select("event_id").in("date_iso", [today, tomorrow]);
  if (!opts || !opts.length) return 0;
  const eventIds = Array.from(new Set(opts.map((o: any) => o.event_id)));
  const { data: events } = await admin.from("events")
    .select("id, name, event_time, confirmed_date_option_id, items_enabled, manually_cancelled")
    .in("id", eventIds).eq("items_enabled", true).is("cancelled_at", null).is("items_reminder_sent_at", null);
  let sent = 0;
  const now = Date.now();
  for (const ev of (events || [])) {
    if (ev.manually_cancelled) continue;
    const iso = await eventDateISO(admin, ev);
    if (!iso) continue;
    const time = ev.event_time ? String(ev.event_time).slice(0, 5) : "";
    const start = time ? romeLocal(iso, +time.slice(0, 2), +time.slice(3, 5)) : romeLocal(iso, 23, 59);
    const moment = time ? new Date(start.getTime() - 4 * 3600 * 1000) : romeLocal(iso, 10, 0);
    if (now < moment.getTime() || now > start.getTime()) continue;
    const { data: claimed } = await admin.from("events").update({ items_reminder_sent_at: new Date().toISOString() })
      .eq("id", ev.id).is("items_reminder_sent_at", null).select("id");
    if (!claimed || !claimed.length) continue;
    const { data: items } = await admin.from("event_items").select("text, taken_by_account_id").eq("event_id", ev.id).not("taken_by_account_id", "is", null);
    const byAcc = new Map<string, string[]>();
    (items || []).forEach((it: any) => {
      const arr = byAcc.get(it.taken_by_account_id) || [];
      arr.push(String(it.text));
      byAcc.set(it.taken_by_account_id, arr);
    });
    if (!byAcc.size) continue;
    const url = siteUrl + "/evento.html?id=" + encodeURIComponent(ev.id) + "&porta=1";
    const ids = Array.from(byAcc.keys());
    const langs = await langsOf(admin, ids);
    for (const id of ids) {
      const lang = langs.get(id) || "it";
      const what = byAcc.get(id)!.join(", ");
      sent += await sendPushToAccounts(admin, [id], {
        title: L(lang, "🎒 Ricordati di portare: ", "🎒 Remember to bring: ") + what,
        body: ev.name + (time ? L(lang, " · alle ", " · at ") + time : L(lang, " · oggi", " · today")) + "\n" + L(lang, "👉 Apri per vedere la lista", "👉 Open to see the list"),
        url, lang, tag: "items|" + ev.id
      });
    }
  }
  return sent;
}

/* Riepilogo dei conti la mattina dopo l'evento, a tutti quelli nei conti
   (anche a chi riceve). Una volta per evento (events.expense_summary_sent_at).
   Stesso calcolo di computeExpenseBalances in data.js. Cron "ask-event-outcome". */
async function sendExpenseSummaries(admin: any, siteUrl: string): Promise<number> {
  const yesterday = addDaysISO(romeISO(new Date()), -1);
  const { data: opts } = await admin.from("date_options").select("id, event_id").eq("date_iso", yesterday);
  if (!opts || !opts.length) return 0;
  const eventIds = Array.from(new Set(opts.map((o: any) => o.event_id)));
  const { data: events } = await admin.from("events")
    .select("id, name, confirmed_date_option_id, manually_cancelled, took_place")
    .in("id", eventIds).eq("expenses_enabled", true).is("cancelled_at", null).is("expense_summary_sent_at", null);
  let sent = 0;
  for (const ev of (events || [])) {
    if (ev.manually_cancelled || ev.took_place === false) continue;
    const iso = await eventDateISO(admin, ev);
    if (iso !== yesterday) continue;
    const { data: expenses } = await admin.from("event_expenses").select("id, amount, paid_by_name, paid_by_account_id").eq("event_id", ev.id);
    if (!expenses || !expenses.length) continue;
    const { data: claimed } = await admin.from("events").update({ expense_summary_sent_at: new Date().toISOString() })
      .eq("id", ev.id).is("expense_summary_sent_at", null).select("id");
    if (!claimed || !claimed.length) continue;
    const { data: shares } = await admin.from("event_expense_shares").select("expense_id, name, account_id").in("expense_id", expenses.map((e: any) => e.id));
    const { data: parts } = await admin.from("participants").select("name, account_id").eq("event_id", ev.id);

    const bal = new Map<string, { name: string; acc: string | null; paid: number; owed: number }>();
    const ensure = (name: string, acc: string | null) => {
      const k = String(name || "").trim().toLowerCase();
      if (!bal.has(k)) bal.set(k, { name: String(name || "").trim(), acc: acc || null, paid: 0, owed: 0 });
      const b = bal.get(k)!;
      if (acc && !b.acc) b.acc = acc;
      return b;
    };
    let total = 0;
    for (const ex of expenses) {
      const amt = Number(ex.amount) || 0;
      total += amt;
      ensure(ex.paid_by_name, ex.paid_by_account_id).paid += amt;
      const sh = (shares || []).filter((s: any) => s.expense_id === ex.id);
      if (!sh.length) continue;
      sh.forEach((s: any) => { ensure(s.name, s.account_id).owed += amt / sh.length; });
    }
    (parts || []).forEach((p: any) => {
      const b = bal.get(String(p.name || "").trim().toLowerCase());
      if (b && !b.acc && p.account_id) b.acc = p.account_id;
    });
    const list = Array.from(bal.values()).map((b) => ({ ...b, net: Math.round((b.paid - b.owed) * 100) / 100 }));
    const cred = list.filter((b) => b.net > 0.01).map((b) => ({ name: b.name, amount: b.net })).sort((a, b) => b.amount - a.amount);
    const debt = list.filter((b) => b.net < -0.01).map((b) => ({ name: b.name, amount: -b.net })).sort((a, b) => b.amount - a.amount);
    const settle: { from: string; to: string; amount: number }[] = [];
    let ci = 0, di = 0;
    while (ci < cred.length && di < debt.length) {
      const a = Math.min(cred[ci].amount, debt[di].amount);
      if (a > 0.01) settle.push({ from: debt[di].name, to: cred[ci].name, amount: Math.round(a * 100) / 100 });
      cred[ci].amount -= a; debt[di].amount -= a;
      if (cred[ci].amount <= 0.01) ci++;
      if (debt[di].amount <= 0.01) di++;
    }
    const url = siteUrl + "/evento.html?id=" + encodeURIComponent(ev.id) + "&spese=1";
    const people = list.filter((b) => b.acc);
    const langs = await langsOf(admin, people.map((b) => b.acc!));
    for (const b of people) {
      const lang = langs.get(b.acc!) || "it";
      const me = b.name.toLowerCase();
      const lines: string[] = [];
      settle.filter((s) => s.from.toLowerCase() === me).forEach((s) => lines.push(L(lang, "Devi dare " + euro(s.amount, lang) + " a " + s.to, "You owe " + s.to + " " + euro(s.amount, lang))));
      settle.filter((s) => s.to.toLowerCase() === me).forEach((s) => lines.push(L(lang, s.from + " ti deve " + euro(s.amount, lang), s.from + " owes you " + euro(s.amount, lang))));
      if (!lines.length) lines.push(L(lang, "Sei in pari 👍", "You're all square 👍"));
      lines.push(L(lang, "Totale " + euro(total, lang) + " · 👉 apri per i dettagli", "Total " + euro(total, lang) + " · 👉 open for details"));
      sent += await sendPushToAccounts(admin, [b.acc!], {
        title: L(lang, "💶 I conti di ", "💶 Expenses for ") + ev.name,
        body: lines.join("\n"), url, lang, tag: "expsum|" + ev.id
      });
    }
  }
  return sent;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const siteUrl = Deno.env.get("SITE_URL") || "https://seeva.it";
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // 1) chiusura automatica del voto (prima dei promemoria)
    let voteResult = { confirmed: 0, askedOrganizer: 0 };
    try { voteResult = await closeDueVotes(admin, siteUrl); } catch (_err) { /* non deve bloccare i promemoria */ }

    // cron ogni 10 minuti con {"mode":"votes"}: chiusura voti + promemoria cosa portare.
    const reqBody = await req.json().catch(() => ({}));
    if (reqBody && reqBody.mode === "votes") {
      let itemReminders = 0;
      try { itemReminders = await sendItemReminders(admin, siteUrl); } catch (_err) { /* ignora */ }
      return json({ votes: voteResult, itemReminders });
    }
    if (reqBody && reqBody.mode === "outcome") {
      let outcomeAsked = 0;
      let expenseSummaries = 0;
      try { outcomeAsked = await askOutcomes(admin, siteUrl); } catch (_err) { /* ignora */ }
      try { expenseSummaries = await sendExpenseSummaries(admin, siteUrl); } catch (_err) { /* ignora */ }
      return json({ votes: voteResult, outcomeAsked, expenseSummaries });
    }

    // 1b) Forse: sollecito 2 giorni prima (indipendente dai promemoria "domani")
    let maybeReminders = 0;
    try { maybeReminders = await sendMaybeReminders(admin, siteUrl); } catch (_err) { /* non blocca il resto */ }

    // 2) promemoria "domani"
    const tomorrow = tomorrowISOInRome();
    const { data: tomorrowOptions, error: optionsErr } = await admin.from("date_options").select("id, event_id").eq("date_iso", tomorrow);
    if (optionsErr) return json({ error: optionsErr.message }, 500);
    const tomorrowOptionIds = (tomorrowOptions || []).map((o: any) => o.id);
    if (!tomorrowOptionIds.length) return json({ votes: voteResult, maybeReminders, checked: 0, remindersSent: 0 });

    const { data: confirmedDue, error: eventsErr } = await admin.from("events")
      .select("id, name, confirmed_date_option_id")
      .in("confirmed_date_option_id", tomorrowOptionIds)
      .is("cancelled_at", null)
      .eq("manually_cancelled", false)
      .is("reminder_sent_at", null);
    if (eventsErr) return json({ error: eventsErr.message }, 500);

    // Eventi a data singola NON confermati (regole vecchie) con la data domani.
    const dueEvents: any[] = (confirmedDue || []).slice();
    const tomorrowEventIds = Array.from(new Set((tomorrowOptions || []).map((o: any) => o.event_id)));
    if (tomorrowEventIds.length) {
      const { data: openDue } = await admin.from("events")
        .select("id, name, manually_cancelled")
        .in("id", tomorrowEventIds)
        .is("confirmed_date_option_id", null)
        .is("cancelled_at", null)
        .is("reminder_sent_at", null);
      for (const ev of (openDue || [])) {
        if (ev.manually_cancelled) continue;
        const { data: allOpts } = await admin.from("date_options").select("id").eq("event_id", ev.id);
        if ((allOpts || []).length !== 1) continue;
        if (await singleDateAllSaidNo(admin, ev, allOpts[0].id)) continue;
        dueEvents.push({ id: ev.id, name: ev.name, confirmed_date_option_id: allOpts[0].id });
      }
    }

    let remindersSent = 0;
    const details: any[] = [];
    for (const event of dueEvents) {
      // Segna subito come avvisato: meglio un promemoria in meno che doppio.
      const { data: claimed } = await admin.from("events")
        .update({ reminder_sent_at: new Date().toISOString() })
        .eq("id", event.id).is("reminder_sent_at", null).select("id");
      if (!claimed || !claimed.length) continue;
      try {
        const r = await sendDayBeforeReminders(admin, event, event.confirmed_date_option_id, siteUrl);
        details.push({ id: event.id, ...r });
        if (r.yes || r.pending || r.maybe) remindersSent++;
      } catch (_err) { /* passa al prossimo evento */ }
    }
    return json({ votes: voteResult, maybeReminders, checked: dueEvents.length, remindersSent, details });
  } catch (err) {
    return json({ error: String(err) }, 500);
  }
});
