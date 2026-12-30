/* Anteprima dei link d'invito su WhatsApp, Telegram, iMessage... (Fil, 2026-12-30).
   Perche' serve: la regola "rewrites" di vercel.json che manda questi programmi a
   /api/og NON scattava mai, perche' Vercel serve prima il file vero /amico.html
   e ignora le regole di riscrittura. Un middleware invece gira PRIMA dei file.
   Fa una cosa sola: se la richiesta e' per /amico.html?token=... ED e' fatta da un
   programma che prepara anteprime (riconosciuto dal user-agent), risponde con
   /api/og (titolo, data, organizzatore, foto). Per le persone vere, e per qualunque
   altro caso o errore, non cambia niente: la richiesta prosegue come sempre. */
export const config = { matcher: ['/amico.html'] };

const BOT = /WhatsApp|facebookexternalhit|Facebot|Twitterbot|TelegramBot|Slackbot|Discordbot|LinkedInBot|SkypeUriPreview|Applebot|vkShare|redditbot|Signal|Viber|Line\//i;
const TOKEN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function middleware(request) {
  try {
    const url = new URL(request.url);
    const token = String(url.searchParams.get('token') || '').trim();
    const ua = request.headers.get('user-agent') || '';
    if (TOKEN.test(token) && BOT.test(ua)) {
      const target = new URL('/api/og?token=' + encodeURIComponent(token), request.url);
      return new Response(null, { headers: { 'x-middleware-rewrite': target.toString() } });
    }
  } catch (err) { /* qualunque problema: si prosegue normalmente */ }
  return new Response(null, { headers: { 'x-middleware-next': '1' } });
}
