import { WebSocket } from 'ws';
import { readFileSync } from 'node:fs';
const TOK = readFileSync('/app/.engine_token','utf8').trim();
const base = 'ws://127.0.0.1:7860';
const out = {};

function engineTest() {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${base}/engine/${TOK}`);
    const seen = [];
    let restarted = false;
    const done = (r) => { try{ws.close();}catch{} resolve(r); };
    ws.on('open', () => ws.send(JSON.stringify({ type:'hello', protocol:1, capabilities:['display','pointer','keyboard','clipboard'] })));
    ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      seen.push(m);
      if (m.type === 'ready' && !restarted) {
        restarted = true;
        ws.send(JSON.stringify({ type:'command', action:'restart' }));
      } else if (m.type === 'ready' && restarted) {
        done({ ok:true, messages: seen.map(x=>x.type), desktop: m.desktop, vncUrl: m.vncUrl });
      }
    });
    ws.on('error', (e) => done({ ok:false, error:String(e.message) }));
    setTimeout(() => done({ ok:false, error:'TIMEOUT', messages: seen.map(x=>x.type) }), 9000);
  });
}
function rfbTest() {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${base}/websockify/${TOK}`);
    ws.on('message', (d) => { const s = Buffer.from(d).toString('latin1').slice(0,12); resolve({ ok: s.startsWith('RFB 003'), banner: s }); try{ws.close();}catch{} });
    ws.on('error', (e) => resolve({ ok:false, error:String(e.message) }));
    setTimeout(() => resolve({ ok:false, error:'TIMEOUT' }), 6000);
  });
}
function badToken() {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${base}/engine/WRONGTOKEN`);
    ws.on('open', () => { resolve({ ok:false, error:'ACCEPTED_BAD_TOKEN' }); try{ws.close();}catch{} });
    ws.on('error', (e) => resolve({ ok: true, rejected: String(e.message).slice(0,60) }));
    setTimeout(() => resolve({ ok:false, error:'TIMEOUT' }), 5000);
  });
}

out.engine = await engineTest();
out.rfb = await rfbTest();
out.guard = await badToken();

// tools through the engine
const t = async (p, b) => (await fetch(`http://127.0.0.1:7860/tool/${p}`, { method: b?'POST':'GET', headers:{'content-type':'application/json','x-nexus-token':TOK}, body: b?JSON.stringify(b):undefined })).json();
await t('focus', { title:'bash' });
out.type = await t('type', { text:'echo ENGINE_PATH_OK > /tmp/engine_proof.txt' });
out.key = await t('key', { key:'Return' });
await new Promise(r=>setTimeout(r,1500));
out.proof = readFileSync('/tmp/engine_proof.txt','utf8').trim();
const noTok = await (await fetch('http://127.0.0.1:7860/tool/screenshot', { method:'POST' })).json();
out.toolGuard = noTok.error || 'LEAK';
console.log(JSON.stringify(out, null, 2));
