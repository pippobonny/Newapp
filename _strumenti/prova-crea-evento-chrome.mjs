import { spawn } from 'node:child_process'; import fs from 'node:fs';
const OUT=process.argv[2]; fs.mkdirSync(OUT,{recursive:true});
const chrome=spawn('/opt/google/chrome/chrome',['--headless=new','--remote-debugging-port=9334','--user-data-dir=/tmp/cdp/prof','--no-first-run','--window-size=412,915','about:blank'],{stdio:'ignore'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let t; for(let i=0;i<40;i++){try{t=await(await fetch('http://localhost:9334/json')).json();if(t.find(x=>x.type==='page'))break;}catch(e){}await sleep(500);}
const ws=new WebSocket(t.find(x=>x.type==='page').webSocketDebuggerUrl); await new Promise(r=>ws.onopen=r);
let id=0;const pend=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')console.log('ERRORE JS:',JSON.stringify(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text).slice(0,300),m.params.exceptionDetails.lineNumber);if(m.id&&pend.has(m.id)){pend.get(m.id)(m.result||m.error);pend.delete(m.id);}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method,params}));});
const ev=async x=>(await send('Runtime.evaluate',{expression:x,awaitPromise:true,returnByValue:true})).result?.value;
const shot=async n=>fs.writeFileSync(`${OUT}/${n}.png`,Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
const cred = fs.readFileSync('/home/filippobonino/Scrivania/App/_chiavi_seeva/account-test-emulatore.txt','utf8');
const EMAIL = cred.match(/email: (\S+)/)[1], PW = cred.match(/password: (\S+)/)[1];
const nav = async u => { await send('Page.navigate',{url:u}); await sleep(3500); };
await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:412,height:915,deviceScaleFactor:1,mobile:true});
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
await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});await ev(`navigator.serviceWorker&&navigator.serviceWorker.getRegistrations().then(r=>r.forEach(x=>x.unregister()))`);await ev(`caches&&caches.keys().then(k=>k.forEach(n=>caches.delete(n)))`);await send('Page.navigate',{url:'http://localhost:8080/crea.html'});await sleep(4500);
const state=()=>ev(`JSON.stringify({label:document.getElementById('crPickLabel').textContent,link:document.getElementById('crDecideLink').textContent,rows:document.querySelectorAll('#dateRowList .date-row').length,addBtn:getComputedStyle(document.getElementById('addDateBtn')).display,tabs:getComputedStyle(document.getElementById('dateModeTabs')).display})`);
console.log('url',await ev('location.href'), await ev('!!document.getElementById("crPickLabel")')); console.log('inizio',await state()); await shot('1_fisso');
await ev(`document.getElementById('crDecideLink').click()`);await sleep(600);console.log('dopo Fai votare',await state());await shot('2_voto');
await ev(`document.getElementById('crDecideLink').click()`);await sleep(600);console.log('torna',await state());
const errs=await ev(`window.__errs||'n/a'`);
ws.close();chrome.kill();process.exit(0);
