import { spawn } from 'node:child_process';
import fs from 'node:fs';
const OUT = process.argv[2], MODE = process.argv[3] || 'tap'; // tap | history
fs.mkdirSync(OUT, { recursive: true });
const cred = fs.readFileSync('/home/filippobonino/Scrivania/App/_chiavi_seeva/account-test-emulatore.txt','utf8');
const EMAIL = cred.match(/email: (\S+)/)[1], PW = cred.match(/password: (\S+)/)[1];
const chrome = spawn('/opt/google/chrome/chrome', ['--headless=new','--remote-debugging-port=9333','--user-data-dir=/tmp/cdp/prof','--no-first-run','--window-size=412,915','--disable-gpu-vsync','about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let targets; for (let i=0;i<40;i++){ try { targets = await (await fetch('http://localhost:9333/json')).json(); if (targets.find(t=>t.type==='page')) break; } catch(e){} await sleep(500); }
const page = targets.find(t=>t.type==='page');
const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r=>ws.onopen=r);
let id=0; const pend=new Map(); const frames=[]; 
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result||m.error); pend.delete(m.id);} else if (m.method==='Page.screencastFrame'){ frames.push({t:Date.now(), d:m.params.data}); send('Page.screencastFrameAck',{sessionId:m.params.sessionId}); } };
const send = (method, params={}) => new Promise(r=>{ const i=++id; pend.set(i,r); ws.send(JSON.stringify({id:i,method,params})); });
const ev = async (expr) => (await send('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true})).result?.value;
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride',{width:412,height:915,deviceScaleFactor:1,mobile:true});
await send('Emulation.setTouchEmulationEnabled',{enabled:true});
const nav = async u => { await send('Page.navigate',{url:u}); await sleep(3500); };
const tapEl = async (sel) => { const r = JSON.parse(await ev(`(function(){var e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'null';var b=e.getBoundingClientRect();return JSON.stringify({x:b.x+b.width/2,y:b.y+b.height/2});})()`)); if(!r) return false; for (const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,x:r.x,y:r.y,button:'left',clickCount:1}); return true; };
// login se serve
await nav('http://localhost:8080/index.html');
let url = await ev('location.pathname');
if (!/index\.html$/.test(url) || (await ev('!!document.getElementById("homeGreeting") && /Ospite|^Ciao$/.test(document.getElementById("homeGreeting").textContent)'))) {
  await nav('http://localhost:8080/profilo.html');
  await ev(`(function(){var a=[...document.querySelectorAll('a,div,span,button')].find(x=>/Hai già un profilo|Accedi/i.test(x.textContent)&&x.children.length===0&&/già|Log in|Accedi/i.test(x.textContent));if(a)a.click();})()`);
  await sleep(800);
  await ev(`(function(){var e=document.getElementById('loginEmail'),p=document.getElementById('loginPassword');e.value=${JSON.stringify(EMAIL)};p.value=${JSON.stringify(PW)};['input','change'].forEach(n=>{e.dispatchEvent(new Event(n,{bubbles:true}));p.dispatchEvent(new Event(n,{bubbles:true}));});document.getElementById('createProfileBtn').click();})()`);
  await sleep(6000);
}
await nav('http://localhost:8080/index.html'); await sleep(2500);
console.log('home:', await ev('document.title+" | "+document.getElementById("homeGreeting")?.textContent'));
console.log('vt supportato:', await ev('CSS.supports("view-transition-name","a") && "PageSwapEvent" in window'));
await send('Page.startScreencast',{format:'jpeg',quality:60,everyNthFrame:1});
const t0 = Date.now();
const ok = await tapEl('.seeva-tabbar a[href*="amici"], .seeva-tabbar [href*="amici"]'); console.log('tap tab amici', ok);
await sleep(1800);
console.log('DBG', await ev('JSON.stringify({from: navigation.activation&&navigation.activation.from&&navigation.activation.from.url, type: navigation.activation&&navigation.activation.navigationType, ct:CSS.supports("selector(:active-view-transition-type(a))")})')); console.log('url dopo apertura:', await ev('location.pathname'));
await tapEl('.seeva-tabbar a[href*="eventi"], .seeva-tabbar [href*="index"]');
await sleep(2200);
console.log('url dopo chiusura:', await ev('location.pathname'));
await send('Page.stopScreencast');
frames.forEach((f,i)=>fs.writeFileSync(`${OUT}/f${String(i).padStart(3,'0')}.jpg`, Buffer.from(f.d,'base64')));
fs.writeFileSync(`${OUT}/times.json`, JSON.stringify(frames.map(f=>f.t-t0)));
console.log('frames', frames.length);
ws.close(); chrome.kill(); process.exit(0);
