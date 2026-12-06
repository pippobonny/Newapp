/* Test delle regole di stato degli eventi (computeEventStatus in data.js).
   Lancio:  TZ=Europe/Rome node tests/stato-eventi.test.cjs
   Non serve installare nulla. Orologio finto: si imposta "adesso" per ogni caso. */
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'data.js'), 'utf8');
const a = src.indexOf('  function localISO(d)');
const b = src.indexOf('  /* ---------- Spese (stile Tricount)');
if (a < 0 || b < 0) { console.error('Non trovo computeEventStatus in data.js'); process.exit(2); }

let NOW = Date.now();
const RealDate = Date;
global.Date = class extends RealDate {
  constructor(...args) { if (args.length === 0) super(NOW); else super(...args); }
  static now() { return NOW; }
};
global.window = {};
function shortDateLabel(x) { return x; }
eval(src.slice(a, b) + ';global.cs = computeEventStatus; global.cd = computeVoteDeadline;');

const D = { A: '2026-12-21', B: '2026-12-22', C: '2026-12-23' };
const ids = { A: 'a', B: 'b', C: 'c' };
const P = (name, ...dates) => ({ name, availableDateOptionIds: dates.map(d => ids[d]) });
function ev(o) {
  o = o || {};
  const dates = o.dates || ['A', 'B', 'C'];
  const inv = (o.invited || ['i1', 'i2', 'i3', 'i4']).map(n => ({ name: n }));
  return Object.assign({
    createdBy: 'Org', createdAt: o.createdAt || '2026-11-24T17:00:00Z',
    invitees: inv,
    dateOptions: dates.map(k => ({ id: ids[k], dateISO: D[k] })),
    participants: o.parts || [P('Org', ...dates)]
  }, o.extra || {});
}
function at(iso) { NOW = new RealDate(iso).getTime(); }

let pass = 0, fail = 0;
function t(nome, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.log('✗ ' + nome + '\n    ' + e.message); }
  at('2026-12-06T12:00:00+01:00'); // ogni test riparte dallo stesso "adesso"

}
function eq(got, want, what) { if (got !== want) throw new Error((what || '') + ' atteso "' + want + '", ottenuto "' + got + '"'); }

at('2026-12-06T12:00:00+01:00');

/* ---- più date ---- */
t('più date, nessuno ha risposto: in attesa', () => eq(cs(ev()).status, 'waiting'));
t('più date, 9 su 13 sì sullo stesso giorno: NON si conferma da solo (bug Cenone)', () => {
  const invited = ['i1','i2','i3','i4','i5','i6','i7','i8','i9','i10','i11','i12'];
  const parts = [P('Org','A','B','C')].concat(['i1','i2','i3','i4','i5','i6','i7','i8'].map(n => P(n, 'B')));
  const r = cs(ev({ invited, parts }));
  eq(r.status, 'waiting'); eq(r.bestOption.dateISO, D.B, 'in testa');
});
t('manca una sola risposta: "quasi"', () => eq(cs(ev({ parts: [P('Org','A'), P('i1','A'), P('i2','A'), P('i3','A')] })).status, 'almost'));
t('hanno risposto tutti, una data in testa: confermato su quella', () => {
  const r = cs(ev({ parts: [P('Org','A','B'), P('i1','B'), P('i2','B'), P('i3','A'), P('i4','B')] }));
  eq(r.status, 'done'); eq(r.bestOption.dateISO, D.B);
});
t('hanno risposto tutti, pareggio: decide l\'organizzatore (tie)', () => {
  const r = cs(ev({ parts: [P('Org','A','B'), P('i1','A'), P('i2','B'), P('i3','A'), P('i4','B')] }));
  eq(r.status, 'tie'); eq(r.tiedOptions.length, 2, 'date in pareggio');
});
t('hanno risposto tutti, nessuno disponibile (più date): tie senza voti, mai annullato da solo', () => {
  const r = cs(ev({ parts: [P('Org','A','B','C'), P('i1'), P('i2'), P('i3'), P('i4')] }));
  eq(r.status, 'tie'); eq(r.noVotes, true);
});
t('voto scaduto, una data in testa: confermato', () => {
  at('2026-12-19T10:00:00+01:00');
  const r = cs(ev({ parts: [P('Org','A','B','C'), P('i1','B')] }));
  eq(r.status, 'done'); eq(r.bestOption.dateISO, D.B); at('2026-12-06T12:00:00+01:00');
});
t('voto scaduto, pareggio: tie', () => {
  at('2026-12-19T10:00:00+01:00');
  const r = cs(ev({ parts: [P('Org','A','B'), P('i1','A'), P('i2','B')] }));
  eq(r.status, 'tie'); at('2026-12-06T12:00:00+01:00');
});
t('un minuto PRIMA della scadenza (19/12 09:00) è ancora in attesa', () => {
  at('2026-12-19T08:59:00+01:00');
  eq(cs(ev({ parts: [P('Org','A','B','C'), P('i1','B')] })).status, 'waiting'); at('2026-12-06T12:00:00+01:00');
});
t('scadenza = 19/12 alle 9:00 per evento creato a novembre', () => {
  const d = cd(ev()); eq(d.getFullYear() + '-' + (d.getMonth()+1) + '-' + d.getDate() + ' ' + d.getHours(), '2026-12-19 9');
});
t('conferma a mano dell\'organizzatore vince su tutto', () => {
  const r = cs(ev({ parts: [P('Org','A','B'), P('i1','A'), P('i2','A'), P('i3','A')], extra: { confirmedDateOptionId: 'c' } }));
  eq(r.status, 'done'); eq(r.bestOption.dateISO, D.C);
});
t('annullato a mano: cancelled (anche con tante risposte)', () => {
  const r = cs(ev({ parts: [P('Org','A'), P('i1','A'), P('i2','A'), P('i3','A')], extra: { manuallyCancelled: true } }));
  eq(r.status, 'cancelled');
});
t('annullato a mano + data confermata insieme: vince la conferma (regola documentata)', () => {
  eq(cs(ev({ extra: { manuallyCancelled: true, confirmedDateOptionId: 'a' } })).status, 'done');
});
t('tutte le date passate, nessuno disponibile: annullato', () => {
  at('2026-12-30T12:00:00+01:00');
  eq(cs(ev({ parts: [P('Org','A','B','C')] })).status, 'cancelled');
});
t('tutte le date passate, ma c\'era un voto: il voto scaduto l\'aveva chiuso -> passato', () => {
  at('2026-12-30T12:00:00+01:00');
  eq(cs(ev({ parts: [P('Org','A','B','C'), P('i1','B')] })).status, 'passato');
});
t('evento senza invitati (dati vecchi): non si chiude mai da solo', () => {
  const e = ev({ invited: [], parts: [P('Org','A'), P('x','A')] });
  e.invitees = [];
  eq(cs(e).status, 'waiting');
});
t('l\'organizzatore da solo non fa risultare "hanno risposto tutti"', () => {
  eq(cs(ev({ parts: [P('Org','A','B','C')] })).status, 'waiting');
});
t('nome organizzatore con maiuscole/spazi diversi non conta come invitato', () => {
  const e = ev({ parts: [P(' org ','A')] }); eq(cs(e).status, 'waiting');
});
t('evento confermato diventa "passato" dopo 36 ore dalla mezzanotte del giorno', () => {
  const e = ev({ extra: { confirmedDateOptionId: 'a' } });
  at('2026-12-22T11:59:00+01:00'); eq(cs(e).status, 'done');
  at('2026-12-22T12:01:00+01:00'); eq(cs(e).status, 'passato'); at('2026-12-06T12:00:00+01:00');
});
t('più date: una data già passata non può vincere', () => {
  at('2026-12-22T10:00:00+01:00');
  const r = cs(ev({ parts: [P('Org','A','B','C'), P('i1','A'), P('i2','A'), P('i3','B'), P('i4','B')] }));
  // A è passata (21/12): restano B (3 voti con Org) e C (1)
  eq(r.bestOption.dateISO, D.B); at('2026-12-06T12:00:00+01:00');
});

/* ---- data unica ---- */
const U = o => ev(Object.assign({ dates: ['C'] }, o));
t('data unica: l\'evento esiste e basta (done) fin dall\'inizio', () => eq(cs(U()).status, 'done'));
t('data unica: tutti rispondono "no": si annulla', () => {
  eq(cs(U({ parts: [P('Org','C'), P('i1'), P('i2'), P('i3'), P('i4')] })).status, 'cancelled');
});
t('data unica: tutti no tranne uno: resta in piedi', () => {
  eq(cs(U({ parts: [P('Org','C'), P('i1','C'), P('i2'), P('i3'), P('i4')] })).status, 'done');
});
t('data unica: annullato a mano resta annullato', () => {
  eq(cs(U({ extra: { manuallyCancelled: true } })).status, 'cancelled');
});
t('data unica passata: "passato"', () => {
  at('2026-12-26T12:00:00+01:00'); eq(cs(U()).status, 'passato'); at('2026-12-06T12:00:00+01:00');
});

/* ---- conteggi ---- */
t('percentuale risposte: 2 su 4 = 50', () => eq(cs(ev({ parts: [P('Org','A'), P('i1','A'), P('i2')] })).percent, 50));
t('"non ci sono mai" conta come risposta ma non come disponibile', () => {
  const r = cs(ev({ parts: [P('Org','A'), P('i1'), P('i2','A')] }));
  eq(r.totalResponded, 2); eq(r.count, 2, 'attivi (Org + i2)');
});


/* ---- "Riapri il voto": stessa simulazione di SeevaData.reopenVote ---- */
function dopoRiapertura(e) {
  const p = JSON.parse(JSON.stringify(e));
  p.confirmedDateOptionId = null; p.confirmedLocationOptionId = null; p.manuallyCancelled = false;
  p.voteOpenedAt = new RealDate(NOW).toISOString();
  return cs(p);
}
t('riapri: confermato a mano, non hanno risposto tutti -> torna in attesa', () => {
  const e = ev({ parts: [P('Org','A','B','C'), P('i1','B')], extra: { confirmedDateOptionId: 'b' } });
  eq(cs(e).status, 'done'); eq(dopoRiapertura(e).status, 'waiting');
});
t('riapri: hanno risposto tutti -> si richiuderebbe subito (il bottone avvisa e non fa nulla)', () => {
  const e = ev({ parts: [P('Org','A','B'), P('i1','B'), P('i2','B'), P('i3','A'), P('i4','B')] });
  eq(dopoRiapertura(e).status, 'done');
});
t('riapri: voto scaduto ieri, la scadenza si sposta avanti -> torna in attesa', () => {
  at('2026-12-19T10:00:00+01:00');
  const e = ev({ parts: [P('Org','A','B','C'), P('i1','B')] });
  eq(cs(e).status, 'done'); eq(dopoRiapertura(e).status, 'waiting');
});
t('riapri: tutte le date ormai passate -> non si riapre (annullato/passato)', () => {
  at('2026-12-30T12:00:00+01:00');
  const e = ev({ parts: [P('Org','A','B','C'), P('i1','B')], extra: { confirmedDateOptionId: 'b' } });
  const st = dopoRiapertura(e).status;
  if (st === 'waiting' || st === 'almost') throw new Error('si riaprirebbe un evento finito: ' + st);
});
t('riapri: dopo la riapertura la scadenza è almeno 2 ore avanti', () => {
  at('2026-12-19T10:00:00+01:00');
  const d = cd(Object.assign(ev(), { voteOpenedAt: new RealDate(NOW).toISOString() }));
  if (d.getTime() < NOW + 2 * 3600 * 1000) throw new Error('scadenza troppo vicina: ' + d);
});

console.log('\n' + pass + ' ok, ' + fail + ' falliti');
process.exit(fail ? 1 : 0);
