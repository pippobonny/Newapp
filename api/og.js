/* Anteprima dei link d'invito (Ondata 2, 2026-12-27).
   Quando un link https://seeva.it/amico.html?token=... viene incollato in
   WhatsApp, Telegram, iMessage ecc., il programma che prepara l'anteprima NON
   esegue il JavaScript della pagina: legge solo i meta tag. Prima trovava
   solo "seeva — Invito", senza foto. Qui (vedi vercel.json: la regola vale
   SOLO per quei programmi, riconosciuti dal user-agent) gli diamo una pagina
   con titolo, data, organizzatore e foto dell'evento.
   Le persone vere NON passano di qui: continuano a ricevere amico.html di sempre.
   Cosa si mostra: nome evento, data (o "N date da votare"), organizzatore, foto.
   Mai: descrizione, luogo, nomi degli invitati. Legge l'evento con la stessa
   funzione pubblica che usa gia' la pagina d'invito (get_event_public, chiave
   pubblica). Se l'evento non si trova: anteprima generica di seeva. */
const SUPABASE_URL = 'https://kruphqdahghxuvutonae.supabase.co';
const SUPABASE_KEY = 'sb_publishable_WU-op4b5mEoqOZpzOYFSaA_P5ElM1y_';
const SITE = 'https://seeva.it';
const DEFAULT_IMAGE = SITE + '/img/og.jpg';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function dateLabel(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return new Intl.DateTimeFormat('it-IT', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
    .format(d).replace(/\./g, '');
}

export function buildPreview(ev, token) {
  const url = SITE + '/amico.html?token=' + encodeURIComponent(token);
  if (!ev || !ev.id) {
    return { title: 'seeva — Sei stato invitato a un evento', description: 'Rispondi con un tocco, anche senza app.', image: DEFAULT_IMAGE, url };
  }
  const opts = (ev.dateOptions || []).map((o) => (o && o.dateISO) || o).filter(Boolean).sort();
  const confirmedOpt = ev.confirmedDateOptionId
    ? (ev.dateOptions || []).filter((o) => o && o.id === ev.confirmedDateOptionId)[0] : null;
  let when = '';
  if (confirmedOpt && confirmedOpt.dateISO) when = dateLabel(confirmedOpt.dateISO);
  else if (opts.length === 1) when = dateLabel(opts[0]);
  else if (opts.length > 1) when = opts.length + ' date da votare';
  if (when && ev.eventTime && opts.length === 1) when += ', ore ' + String(ev.eventTime).slice(0, 5);
  const cancelled = !!(ev.cancelledAt || ev.manuallyCancelled);
  const who = ev.createdBy ? String(ev.createdBy) : '';
  let title = String(ev.name || 'Evento');
  if (cancelled) title = 'Annullato: ' + title;
  else if (when) title += ' · ' + when;
  const description = cancelled
    ? 'Questo evento è stato annullato.'
    : (who ? who + ' ti ha invitato. ' : 'Sei stato invitato. ') + 'Rispondi con un tocco, anche senza app.';
  // solo formati che WhatsApp sa mostrare (le foto .heic no: si usa l'immagine di seeva)
  const image = /^https:\/\/[^?#]+\.(jpe?g|png|webp|gif)(\?.*)?$/i.test(String(ev.photoUrl || '')) ? ev.photoUrl : DEFAULT_IMAGE;
  return { title, description, image, url };
}

export function renderHTML(p) {
  return '<!doctype html><html lang="it"><head><meta charset="utf-8">'
    + '<title>' + esc(p.title) + '</title>'
    + '<meta name="description" content="' + esc(p.description) + '">'
    + '<meta property="og:type" content="website"><meta property="og:site_name" content="seeva">'
    + '<meta property="og:title" content="' + esc(p.title) + '">'
    + '<meta property="og:description" content="' + esc(p.description) + '">'
    + '<meta property="og:image" content="' + esc(p.image) + '">'
    + '<meta property="og:url" content="' + esc(p.url) + '"><meta property="og:locale" content="it_IT">'
    + '<meta name="twitter:card" content="summary_large_image">'
    + '<meta name="twitter:title" content="' + esc(p.title) + '">'
    + '<meta name="twitter:description" content="' + esc(p.description) + '">'
    + '<meta name="twitter:image" content="' + esc(p.image) + '">'
    + '<link rel="canonical" href="' + esc(p.url) + '"></head><body>'
    + '<p><a href="' + esc(p.url) + '">' + esc(p.title) + '</a></p></body></html>';
}

export default async function handler(req, res) {
  const token = String((req.query && req.query.token) || '').trim();
  let ev = null;
  if (UUID.test(token)) {
    try {
      const r = await fetch(SUPABASE_URL + '/rest/v1/rpc/get_event_public', {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_share_token: token })
      });
      if (r.ok) ev = await r.json();
    } catch (err) { ev = null; }
  }
  const html = renderHTML(buildPreview(ev, UUID.test(token) ? token : ''));
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  res.end(html);
}
