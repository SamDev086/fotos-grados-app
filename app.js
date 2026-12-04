(() => {
'use strict';
const SB_URL = 'https://latilrxgkcnnvxpqltgy.supabase.co';
const SB_KEY = 'sb_publishable_E4T8Vx-YfYInRWeahN0Xzw__1XsXViH';
const PIN_HASH = '67ce0531fb115fc2428d175640d086479cd6a58f5e60bb0f68c7a10923398948';
const LS = 'fg_state_v1';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

/* ---------- storage (localStorage with in-memory fallback) ---------- */
let mem = {};
const store = {
  get(k){ try { return localStorage.getItem(k); } catch { return mem[k] ?? null; } },
  set(k,v){ try { localStorage.setItem(k,v); } catch { mem[k]=v; } },
};
const sess = {
  get(k){ try { return sessionStorage.getItem(k); } catch { return mem['s_'+k] ?? null; } },
  set(k,v){ try { sessionStorage.setItem(k,v); } catch { mem['s_'+k]=v; } },
  del(k){ try { sessionStorage.removeItem(k); } catch { delete mem['s_'+k]; } },
};

/* ---------- state ---------- */
const now = () => new Date().toISOString();
const uid = () => (crypto.randomUUID ? crypto.randomUUID() :
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return (c==='x'?r:(r&3|8)).toString(16)}));

function seedState(){ return { eventos:{}, clientes:{}, dirtyE:[], dirtyC:[], ev:null, pin:null }; }
function blankCliente(o){
  return Object.assign({ celular:'', quiere:false, fotos_ind:0, fotos_grup:0, abono:0, metodo:null, nota:'', entregado:false, registrado_at:null, eliminado:false, wa_firma:null, editado:false, editando:false, express_dias:null, recargo:0, tipos:[] }, o);
}
let st;
try { st = JSON.parse(store.get(LS)) || seedState(); } catch { st = seedState(); }
st.dirtyE = st.dirtyE || []; st.dirtyC = st.dirtyC || [];
const save = () => store.set(LS, JSON.stringify(st));

/* ---------- money ---------- */
const precioInd = n => n <= 0 ? 0 : n === 1 ? 15000 : n * 12000;
const base = c => precioInd(c.fotos_ind) + c.fotos_grup * 10000;
const total = c => { const b = base(c); return b ? b + (c.recargo||0) : 0; };
const saldo = c => Math.max(0, total(c) - (c.abono||0));
const celD = c => (c.celular||'').replace(/\D/g,'');
const celBad = c => { const n = celD(c).length; return n > 0 && n !== 10 && n !== 12; };
const celOk = c => { const n = celD(c).length; return n === 10 || n === 12; };
const firma = c => `${celD(c)}|${c.fotos_ind}|${c.fotos_grup}|${c.abono||0}` + (c.recargo ? `|${c.recargo}|${c.express_dias}` : '');
const waPend = c => total(c) > 0 && celOk(c) && c.wa_firma !== firma(c);
const TIPOS = { recibiendo:'Recibiendo el diploma', despues:'Después del diploma', familia:'Con familia', grupo:'Con grupo' };
const tiposDe = c => (Array.isArray(c.tipos) ? c.tipos : []).filter(k => TIPOS[k]);
const ESTADO_URL = 'https://samdev086.github.io/fotos-grados-app/#estado';
const money = v => '$' + Math.round(v).toLocaleString('es-CO');
const estado = c => { const t = total(c); if (!t) return c.celular ? 'contacto' : 'nada'; return saldo(c) === 0 ? 'pagado' : 'debe'; };

/* ---------- dates ---------- */
const ev = () => st.eventos[st.ev] || { nombre:'Cargando…', fecha:new Date().toISOString().slice(0,10), dias_entrega:4, info_pago:'Efectivo o transferencia' };
function entregaDate(c){
  const e = ev(); const base = c && c.registrado_at ? new Date(c.registrado_at) : new Date(e.fecha + 'T12:00:00');
  const d = new Date(base); d.setDate(d.getDate() + (c && c.express_dias ? Number(c.express_dias) : (Number(e.dias_entrega)||0))); return d;
}
const fmtDate = d => d.toLocaleDateString('es-CO', { weekday:'long', day:'numeric', month:'long' });

/* ---------- normalize ---------- */
const norm = s => (s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

/* ---------- mutations ---------- */
function touchC(c){
  if (!st.clientes[c.id]) { if (!c.nombre.trim()) return; st.clientes[c.id] = c; }
  c.quiere = total(c) > 0 || !!c.celular;
  if (total(c) > 0 && !c.registrado_at) c.registrado_at = now();
  c.updated_at = now();
  if (!st.dirtyC.includes(c.id)) st.dirtyC.push(c.id);
  save(); scheduleSync();
}
function touchE(e){ e.updated_at = now(); if (!st.dirtyE.includes(e.id)) st.dirtyE.push(e.id); save(); scheduleSync(); }

/* ---------- sync ---------- */
let syncTimer = null, syncing = false, lastErr = null;
function setSync(){
  const el = $('#sync'), n = st.dirtyC.length + st.dirtyE.length;
  el.classList.remove('pend','off');
  if (lastErr === 'pin') { el.classList.add('off'); el.lastChild.textContent = 'PIN no válido en servidor'; return; }
  if (!navigator.onLine || lastErr) { el.classList.add(n ? 'off' : 'pend'); el.lastChild.textContent = n ? `Sin conexión · ${n} por subir` : 'Sin conexión'; return; }
  if (n || syncing) { el.classList.add('pend'); el.lastChild.textContent = 'Guardando…'; return; }
  el.lastChild.textContent = 'Guardado en la nube';
}
function scheduleSync(ms=800){ clearTimeout(syncTimer); syncTimer = setTimeout(sync, ms); setSync(); }
async function rpc(fn, body){
  const ctl = new AbortController(); const to = setTimeout(()=>ctl.abort(), 12000);
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/${fn}`, { method:'POST', signal:ctl.signal,
      headers:{ apikey:SB_KEY, Authorization:`Bearer ${SB_KEY}`, 'Content-Type':'application/json' }, body:JSON.stringify(body) });
    const j = await r.json().catch(()=>null);
    if (!r.ok) { const e = new Error(j?.message||r.status); e.pin = j?.code === '28000'; throw e; }
    return j;
  } finally { clearTimeout(to); }
}
async function sync(){
  if (syncing || !st.pin) return; syncing = true; setSync();
  const t0 = now();
  try {
    const dE = [...st.dirtyE], dC = [...st.dirtyC];
    if (dE.length || dC.length) {
      await rpc('fg_push', { p_pin:st.pin, p_eventos:dE.map(id=>st.eventos[id]).filter(Boolean), p_clientes:dC.map(id=>st.clientes[id]).filter(Boolean) });
      st.dirtyE = st.dirtyE.filter(id => !dE.includes(id) || st.eventos[id].updated_at > t0);
      st.dirtyC = st.dirtyC.filter(id => !dC.includes(id) || st.clientes[id].updated_at > t0);
    }
    const data = await rpc('fg_pull', { p_pin:st.pin });
    merge(data);
    lastErr = null; save();
  } catch (e) { lastErr = e.pin ? 'pin' : 'net'; if (!st.ev && !sheetOpen) render(); }
  finally { syncing = false; setSync(); }
}
function merge(data){
  let changed = false;
  for (const e of data.eventos||[]) { const l = st.eventos[e.id]; if (!l || (!st.dirtyE.includes(e.id) && new Date(e.updated_at) >= new Date(l.updated_at))) { st.eventos[e.id] = e; changed = true; } }
  for (const c of data.clientes||[]) { const l = st.clientes[c.id]; if (!l || (!st.dirtyC.includes(c.id) && new Date(c.updated_at) >= new Date(l.updated_at))) { if (l) Object.assign(l, blankCliente(c)); else st.clientes[c.id] = blankCliente(c); changed = true; } }
  if (!st.eventos[st.ev]) st.ev = Object.values(st.eventos).filter(e=>!e.eliminado).sort((a,b)=>b.fecha.localeCompare(a.fecha))[0]?.id || null;
  if (!sheetOpen) render();
  if (!edOpen && !$('#edit').classList.contains('hidden')) renderEdit();
}
window.addEventListener('online', () => { lastErr = null; scheduleSync(100); });
window.addEventListener('offline', setSync);
setInterval(() => { if (sess.get('ok')) sync(); }, 30000);
document.addEventListener('visibilitychange', () => { if (!document.hidden && sess.get('ok')) sync(); });

/* ---------- PIN ---------- */
let pinBuf = '', lockReturn = 'app';
async function sha(s){
  if (crypto.subtle) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join(''); }
  return null;
}
function drawDots(){ $$('#pinDots i').forEach((d,i)=>d.classList.toggle('f', i < pinBuf.length)); }
$('#pad').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.k === 'info') return showInfo(true);
  if (b.dataset.k === 'del') { pinBuf = pinBuf.slice(0,-1); return drawDots(); }
  if (pinBuf.length >= 4) return;
  pinBuf += b.textContent.trim(); drawDots();
  if (pinBuf.length === 4) {
    const h = await sha('fg-salt-' + pinBuf);
    const ok = h ? h === PIN_HASH : pinBuf === '2907';
    if (ok) { st.pin = pinBuf; save(); sess.set('ok','1'); pinBuf=''; drawDots(); openApp(); sync(); }
    else { const d=$('#pinDots'); d.classList.add('err'); if (navigator.vibrate) navigator.vibrate(120); setTimeout(()=>{d.classList.remove('err'); pinBuf=''; drawDots();}, 380); }
  }
});
function showScreen(id){ ['lock','info','app','edit'].forEach(s => $('#'+s).classList.toggle('hidden', s!==id)); window.scrollTo(0,0); }
function openApp(){ if (sess.get('mode') === 'edit') return openEdit(); showScreen('app'); render(); }
function lock(){ sess.del('ok'); showScreen('lock'); }

/* ---------- INFO ---------- */
function showInfo(){
  const e = ev();
  $('#infoEntrega').textContent = `${e.dias_entrega} días`;
  $('#infoEntregaFecha').textContent = `${e.dias_entrega} días · si te tomas hoy, el ${fmtDate(entregaDate(null))}`;
  $('#infoPago').textContent = e.info_pago || 'Efectivo o transferencia';
  sess.del('ok'); showScreen('info');
}
$('#infoExit').onclick = () => showScreen('lock');
$('#btnShowInfo').onclick = showInfo;

/* ---------- LIST ---------- */
let filtro = 'todos', q = '', verTotal = false, nomPrimero = store.get('fg_nf') === '1';
function partes(c){
  const w = c.nombre.trim().split(/\s+/); if (w.length < 3) return null;
  let i = 0; const skip = () => { if (/^(de|del)$/i.test(w[i])) { i++; if (/^(la|los|las)$/i.test(w[i])) i++; } i++; };
  skip(); skip(); if (i >= w.length) return null;
  return [w.slice(0,i).join(' '), w.slice(i).join(' ')];
}
const dispName = c => { if (!nomPrimero || !c.de_lista) return c.nombre; const p = partes(c); return p ? `${p[1]} ${p[0]}` : c.nombre; };
const clientesEv = () => Object.values(st.clientes).filter(c => c.evento_id === st.ev && !c.eliminado)
  .sort((a,b) => (a.de_lista===b.de_lista ? 0 : a.de_lista ? -1 : 1) || (a.orden||1e9)-(b.orden||1e9) || a.nombre.localeCompare(b.nombre));
function passF(c,f){ const s = estado(c); return f==='todos' || (f==='fotos' && total(c)>0) || (f==='debe' && s==='debe') || (f==='pagado' && s==='pagado') || (f==='wa' && waPend(c)); }
function render(){
  const e = ev(); $('#evName').textContent = e.nombre;
  const all = clientesEv();
  const conP = all.filter(c=>total(c)>0).sort((a,b)=>(b.registrado_at||'').localeCompare(a.registrado_at||''));
  $('#stack').innerHTML = conP.length ? conP.slice(0,4).map(c=>avatar(c)).join('') + (conP.length>4?`<span class="more">+${conP.length-4}</span>`:'')
    : `<span class="empty-st">Aún sin pedidos</span>`;
  const tot = money(conP.reduce((a,c)=>a+total(c),0)), tt = $('#topTotal');
  tt.textContent = verTotal ? tot : '$ ••••••'; tt.classList.toggle('masked', !verTotal);
  $('#btnEye use').setAttribute('href', verTotal ? '#i-eyeoff' : '#i-eye'); $('#btnEye').setAttribute('aria-label', verTotal ? 'Ocultar valor' : 'Mostrar valor');
  const nWa = all.filter(waPend).length; $('#chips [data-f="wa"]').classList.toggle('hidden', !nWa && filtro !== 'wa');
  $('#topSub').textContent = `${conP.length} pedido${conP.length===1?'':'s'} · ${all.length} personas`;
  $$('#chips button').forEach(b => { b.classList.toggle('on', b.dataset.f===filtro); b.querySelector('b').textContent = all.filter(c=>passF(c,b.dataset.f)).length; });
  const qq = norm(q).trim().split(/\s+/).filter(Boolean);
  const rows = all.filter(c => passF(c,filtro) && qq.every(t => norm(c.nombre).includes(t) || (c.celular||'').includes(t)));
  const ul = $('#list');
  if (!st.ev) { ul.innerHTML = `<li class="empty">${lastErr ? 'Sin conexión. Conéctate a internet una vez para descargar la lista.' : 'Descargando la lista…'}</li>`; setSync(); return; }
  if (!rows.length) {
    ul.innerHTML = `<li class="empty">${q ? `No hay nadie con “${esc(q)}”<br><button class="btn" id="addFromQ">Agregar “${esc(q)}”</button>` : 'Nadie en este filtro'}</li>`;
    const a = $('#addFromQ'); if (a) a.onclick = () => addPersona(q);
  } else {
    ul.innerHTML = rows.map(c => {
      const s = estado(c), t = total(c), parts = [];
      if (!c.de_lista) parts.push('Externo');
      if (c.fotos_ind) parts.push(`${c.fotos_ind} ind`); if (c.fotos_grup) parts.push(`${c.fotos_grup} grup`);
      if (t>0 && !c.celular) parts.push(`<span class="miss">Sin celular</span>`); else if (celBad(c)) parts.push(`<span class="miss">Cel incompleto</span>`);
      const has = t>0 || c.celular;
      const subHtml = parts.length || c.celular ? `<div class="sub">${parts.map(x=>x.startsWith('<')?x:`<span>${x}</span>`).join('<i class="dot"></i>')}${c.celular?`${parts.length?'<i class="dot"></i>':''}<span class="ph">${fmtCel(c.celular)}</span>`:''}</div>`
                    : `<div class="num">N° ${String(c.orden||0).padStart(2,'0')}</div>`;
      const amt = s==='debe' ? `<div class="amt"><b>${money(saldo(c))}</b><span class="pill">Debe</span></div>`
                : s==='pagado' ? `<div class="amt"><b>${money(t)}</b><span class="pill">Pagado</span></div>`
                : `<span class="go"><svg class="ic"><use href="#i-chev"/></svg></span>`;
      return `<li class="item ${s}${has?' has':''}${t>0?' ord':''}" data-id="${c.id}">${avatar(c, !has)}<div class="m"><div class="nm"><span class="t">${esc(dispName(c))}</span>${waPend(c)?'<span class="wa-pend" title="WhatsApp sin enviar"><svg class="ic"><use href="#i-wa"/></svg></span>':''}</div>${subHtml}</div>${amt}</li>`;
    }).join('');
  }
  setSync();
  if (!$('#tabResumen').classList.contains('hidden')) renderResumen();
}
$('#list').addEventListener('click', e => { const li = e.target.closest('.item'); if (li) openSheet(li.dataset.id); });
$('#q').addEventListener('input', e => { q = e.target.value; $('#qClear').classList.toggle('hidden', !q); render(); });
$('#qClear').onclick = () => { q=''; $('#q').value=''; $('#qClear').classList.add('hidden'); render(); $('#q').focus(); };
let lpT = null, lpFired = false;
$('#chips').addEventListener('click', e => { const b=e.target.closest('button'); if (!b) return; if (lpFired) { lpFired = false; return; } filtro=b.dataset.f; render(); });
const todosBtn = $('#chips [data-f="todos"]');
todosBtn.addEventListener('pointerdown', () => { lpFired = false; clearTimeout(lpT); lpT = setTimeout(() => {
  lpFired = true; nomPrimero = !nomPrimero; store.set('fg_nf', nomPrimero ? '1' : '0');
  if (navigator.vibrate) navigator.vibrate(30); render(); toast(nomPrimero ? 'Nombres primero' : 'Apellidos primero');
}, 550); });
['pointerup','pointerleave','pointercancel'].forEach(ev => todosBtn.addEventListener(ev, () => clearTimeout(lpT)));
todosBtn.addEventListener('contextmenu', e => e.preventDefault());
$('#btnEye').onclick = () => { verTotal = !verTotal; render(); };
$('#fab').onclick = () => addPersona('');
function addPersona(nombre){
  if (!st.ev) return toast('Espera a que cargue la lista');
  const c = blankCliente({ id:uid(), evento_id:st.ev, orden:null, nombre:nombre.trim(), de_lista:false, updated_at:now() });
  touchC(c); openSheet(c, true);
}
const esc = s => (s||'').replace(/[&<>"]/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m]));
const fmtCel = s => { const d=(s||'').replace(/\D/g,''); return d.length===10 ? `${d.slice(0,3)} ${d.slice(3,6)} ${d.slice(6)}` : d; };

/* ---------- SHEET ---------- */
let cur = null, sheetOpen = false;
var edOpen = false, edCur = null;
const tieneDatos = c => total(c) > 0 || !!c.celular || (c.abono||0) > 0 || !!(c.nota||'').trim();
let closeArm = 0;
function openSheet(ref, isNew){
  cur = typeof ref === 'string' ? st.clientes[ref] : ref; sheetOpen = true; closeArm = 0;
  $('#shCel').classList.remove('bad'); $('#shNombre').classList.remove('bad');
  $('#sheet').classList.remove('hidden'); $('#sheetBg').classList.remove('hidden');
  $('#sheet').scrollTop = 0;
  const n = $('#shNombre'); n.value = dispName(cur); n.readOnly = cur.de_lista;
  paintAvatar();
  $('#shCel').value = fmtCel(cur.celular);
  $('#shNota').value = cur.nota || '';
  $('#abonoRow').classList.add('hidden');
  $('#shBorrar').textContent = cur.de_lista ? 'Borrar datos de esta persona' : 'Quitar persona';
  paintSheet();
  paintHint();
  if (isNew && !cur.nombre) n.focus(); else if (!isNew && !tieneDatos(cur)) $('#shCel').focus();
}
function paintSheet(){
  const c = cur, t = total(c), s = saldo(c);
  $('#shInd').textContent = c.fotos_ind; $('#shGrup').textContent = c.fotos_grup;
  $('#shIndHint').textContent = c.fotos_ind >= 1 ? `${c.fotos_ind} × ${money(c.fotos_ind===1?15000:12000)} = ${money(precioInd(c.fotos_ind))}` : '1 = $15.000 · 2+ = $12.000 c/u';
  $('#shTotal').textContent = money(t); $('#shAbono').textContent = money(c.abono||0);
  const sEl = $('#shSaldo'); sEl.textContent = money(s); sEl.className = t && !s ? 'zero' : s ? 'neg' : '';
  $('#payAll').classList.toggle('sel', t>0 && s===0);
  $('#payPart').classList.toggle('sel', (c.abono||0)>0 && s>0);
  $('#payNone').classList.toggle('sel', !(c.abono||0) && t>0);
  $$('#metodo button').forEach(b => b.classList.toggle('on', b.dataset.m===c.metodo));
  $('#metodo').classList.toggle('hidden', !(c.abono>0));
  $('#shEntrega').textContent = t ? fmtDate(entregaDate(c)) + (c.express_dias ? ' · exprés' : '') : '—';
  $('#shEntregado').checked = !!c.entregado;
  const tp = tiposDe(c); $$('#shTipos button').forEach(b => { const on = tp.includes(b.dataset.t); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  const cel = celD(c); const wa = $('#shWa');
  wa.classList.toggle('dis', cel.length < 10 || celBad(c) || t === 0);
  if (cel.length >= 10) wa.href = `https://wa.me/${cel.length===10?'57'+cel:cel}?text=${encodeURIComponent(waMsg(c))}`;
}
function waMsg(c){
  const nombre = primerNombre(c);
  const items = []; if (c.fotos_ind) items.push(`${c.fotos_ind} foto${c.fotos_ind>1?'s':''} individual${c.fotos_ind>1?'es':''}: ${money(precioInd(c.fotos_ind))}`);
  if (c.fotos_grup) items.push(`${c.fotos_grup} foto${c.fotos_grup>1?'s':''} grupal${c.fotos_grup>1?'es':''}: ${money(c.fotos_grup*10000)}`);
  if (c.recargo && base(c)) items.push(`Entrega exprés (${c.express_dias} día${c.express_dias>1?'s':''}): ${money(c.recargo)}`);
  const t = total(c), s = saldo(c);
  let m = `Hola ${nombre}, quedó registrado tu pedido de fotos (${ev().nombre}).`;
  if (items.length) {
    m += `\n\n${items.join('\n')}`;
    if (tiposDe(c).length) m += `\nTipo: ${tiposDe(c).map(k => TIPOS[k].toLowerCase()).join(', ')}`;
    if (items.length > 1) m += `\nTotal: ${money(t)}`;
    m += !s ? `\nPago completo. ¡Gracias!` : c.abono ? `\nAbonado: ${money(c.abono)}\nPendiente: ${money(s)}` : `\nPendiente por pagar.`;
  }
  if (t) m += `\n\nTus fotos estarán listas el ${fmtDate(entregaDate(c))}.`;
  if (s) m += ` Se entregan con el pago completo.`;
  if (t) m += `\n\nPuedes ver el estado de tus fotos aquí: ${ESTADO_URL}`;
  return m;
}
function primerNombre(c){
  const w = c.nombre.trim().split(/\s+/); if (!c.de_lista || w.length < 3) return w[0];
  let i = 0; const skip = () => { if (/^(de|del)$/i.test(w[i])) { i++; if (/^(la|los|las)$/i.test(w[i])) i++; } i++; };
  skip(); skip(); return w[i] || w[0];
}
function initials(c){
  const w = c.nombre.trim().split(/\s+/).filter(Boolean); if (!w.length) return '?';
  if (!c.de_lista || w.length < 3) return (w[0][0] + (w[1]?w[1][0]:'')).toUpperCase();
  return (primerNombre(c)[0] + w[0][0]).toUpperCase();
}
function hue(id){ let h=0; for (const ch of id) h=(h*31+ch.charCodeAt(0))|0; return Math.abs(h)%6; }
function avatar(c, off){ return `<span class="av ${off?'off':'g'+hue(c.id)}">${esc(initials(c))}</span>`; }
function paintAvatar(){ const a=$('#shAvatar'); a.className = 'av sh-avatar g'+hue(cur.id); a.textContent = initials(cur); }
const cap = s => s ? s[0].toUpperCase()+s.slice(1).toLowerCase() : s;
function paintHint(){
  const h = $('#shHint'), t = h.querySelector('span'), n = celD(cur).length;
  h.className = 'sh-hint';
  if (!cur.de_lista && !cur.nombre.trim()) { h.classList.add('warn'); t.textContent = 'Escribe el nombre para registrarla'; return; }
  if (celBad(cur)) { h.classList.add('warn'); t.textContent = n < 10 ? `Número incompleto · faltan ${10-n} dígito${10-n===1?'':'s'}` : 'Número con dígitos de más'; return; }
  $('#shCel').classList.remove('bad'); $('#shNombre').classList.remove('bad');
  if (celD(cur).length && total(cur) === 0) { t.textContent = 'Agrega las fotos para poder enviar el WhatsApp'; return; }
  if (waPend(cur) && cur.wa_firma) { h.classList.add('warn'); t.textContent = 'Cambió el pedido · envíale el WhatsApp actualizado'; return; }
  if (waPend(cur)) { t.textContent = 'Guardado · falta enviarle el WhatsApp'; return; }
  t.textContent = st.clientes[cur.id] && tieneDatos(cur) ? 'Guardado · se guarda solo mientras escribes' : 'Todo se guarda solo mientras escribes';
}
function flag(el, msg){
  const h = $('#shHint'); h.className = 'sh-hint err'; h.querySelector('span').textContent = msg;
  el.classList.add('bad'); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
  if (navigator.vibrate) navigator.vibrate([20,40,20]);
}
// returns true if the sheet was closed
function closeSheet(force){
  if (!cur) return true;
  const isDraft = !st.clientes[cur.id];
  if (!force && !cur.de_lista && !cur.nombre.trim() && tieneDatos(cur)) {
    flag($('#shNombre'), 'Falta el nombre. Escríbelo para no perder los datos'); return false;
  }
  if (!force && celBad(cur) && Date.now() - closeArm > 4000) {
    closeArm = Date.now();
    const n = celD(cur).length;
    flag($('#shCel'), (n < 10 ? `Número incompleto (${n} de 10). ` : 'Número con dígitos de más. ') + 'Toca otra vez para salir así');
    return false;
  }
  let msg = null;
  if (!cur.de_lista && !cur.nombre.trim()) { if (!isDraft) { cur.eliminado = true; touchC(cur); } }
  else if (!isDraft && tieneDatos(cur)) msg = waPend(cur) ? `Guardado · falta enviarle el WhatsApp a ${primerNombre(cur)}` : 'Guardado · ' + primerNombre(cur);
  sheetOpen = false; $('#sheet').classList.add('hidden'); $('#sheetBg').classList.add('hidden');
  if (document.activeElement) document.activeElement.blur();
  cur = null; closeArm = 0; render();
  if (msg) toast(msg);
  return true;
}
$('#shClose').onclick = () => closeSheet(); $('#sheetBg').onclick = () => closeSheet(); $('#shSave').onclick = () => closeSheet();
document.addEventListener('keydown', e => { if (e.key==='Escape' && sheetOpen) closeSheet(); });
$('#shWa').addEventListener('click', e => {
  if ($('#shWa').classList.contains('dis')) { e.preventDefault(); return; }
  if (!cur.de_lista && !cur.nombre.trim()) { e.preventDefault(); flag($('#shNombre'), 'Falta el nombre'); return; }
  const nm = primerNombre(cur);
  cur.wa_firma = firma(cur); touchC(cur); closeSheet(true); toast('Guardado · WhatsApp abierto para ' + nm);
});
$('#shNombre').addEventListener('input', e => { if (!cur.de_lista) { cur.nombre = e.target.value; touchC(cur); paintAvatar(); paintHint(); paintSheet(); } });
$('#shCel').addEventListener('input', e => {
  const d = e.target.value.replace(/\D/g,'').slice(0,12); cur.celular = d; touchC(cur);
  const f = fmtCel(d); if (f !== e.target.value) e.target.value = f; closeArm = 0; paintSheet(); paintHint();
  if ((d.length === 10 && d[0] !== '5') || d.length === 12) e.target.blur();
});
$('#shTipos').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const k = b.dataset.t, tp = tiposDe(cur);
  cur.tipos = tp.includes(k) ? tp.filter(x => x !== k) : Object.keys(TIPOS).filter(x => x === k || tp.includes(x));
  touchC(cur); if (navigator.vibrate) navigator.vibrate(10); paintSheet(); });
$('#shNota').addEventListener('input', e => { cur.nota = e.target.value; touchC(cur); });
$$('.stepper button').forEach(b => b.addEventListener('click', () => {
  const k = b.dataset.s==='ind' ? 'fotos_ind' : 'fotos_grup';
  const wasPaid = total(cur)>0 && saldo(cur)===0;
  cur[k] = Math.max(0, (cur[k]||0) + Number(b.dataset.d));
  if (cur.abono > total(cur)) cur.abono = total(cur);
  touchC(cur); paintSheet(); paintHint();
  if (wasPaid && saldo(cur)>0) toast('Cambió el total: ahora debe ' + money(saldo(cur)));
  if (navigator.vibrate) navigator.vibrate(15);
}));
$('#payAll').onclick = () => { if (!total(cur)) return toast('Primero agrega las fotos'); cur.abono = total(cur); if (!cur.metodo) cur.metodo='Efectivo'; $('#abonoRow').classList.add('hidden'); touchC(cur); paintSheet(); toast('Pago completo registrado'); };
$('#payNone').onclick = () => { cur.abono = 0; cur.metodo = null; $('#abonoRow').classList.add('hidden'); touchC(cur); paintSheet(); };
$('#payPart').onclick = () => { if (!total(cur)) return toast('Primero agrega las fotos'); $('#abonoRow').classList.toggle('hidden'); const i=$('#abonoIn'); i.value = cur.abono ? cur.abono.toLocaleString('es-CO') : ''; i.focus(); };
$('#abonoIn').addEventListener('input', e => { const d=e.target.value.replace(/\D/g,''); e.target.value = d ? Number(d).toLocaleString('es-CO') : ''; });
const saveAbono = () => { const v = Number($('#abonoIn').value.replace(/\D/g,''))||0; cur.abono = Math.min(v, total(cur)); if (cur.abono && !cur.metodo) cur.metodo='Efectivo'; $('#abonoRow').classList.add('hidden'); touchC(cur); paintSheet(); toast('Abono de ' + money(cur.abono)); };
$('#abonoOk').onclick = saveAbono;
$('#abonoIn').addEventListener('keydown', e => { if (e.key==='Enter') saveAbono(); });
$('#metodo').addEventListener('click', e => { const b=e.target.closest('button'); if (b) { cur.metodo=b.dataset.m; touchC(cur); paintSheet(); } });
$('#shEntregado').onchange = e => { cur.entregado = e.target.checked; touchC(cur); };
function confirmar(t, sub, yes){
  return new Promise(res => {
    $('#dlgT').textContent = t; $('#dlgS').textContent = sub; $('#dlgYes').textContent = yes;
    $('#dlg').classList.remove('hidden'); $('#dlgBg').classList.remove('hidden');
    const done = v => { $('#dlg').classList.add('hidden'); $('#dlgBg').classList.add('hidden'); $('#dlgYes').onclick = $('#dlgNo').onclick = $('#dlgBg').onclick = null; res(v); };
    $('#dlgYes').onclick = () => done(true); $('#dlgNo').onclick = () => done(false); $('#dlgBg').onclick = () => done(false);
  });
}
$('#shBorrar').onclick = async () => {
  const nm = cur.nombre.trim() || 'esta persona';
  const ok = await confirmar(cur.de_lista ? '¿Borrar los datos?' : '¿Quitar a esta persona?',
    cur.de_lista ? `Se borran el celular, las fotos y los pagos de ${nm}. El nombre sigue en la lista.` : `${nm} se quitará de la lista con todos sus datos.`,
    cur.de_lista ? 'Borrar' : 'Quitar');
  if (!ok || !cur) return;
  if (cur.de_lista) Object.assign(cur, { celular:'', fotos_ind:0, fotos_grup:0, abono:0, metodo:null, nota:'', entregado:false, registrado_at:null, wa_firma:null, editado:false, editando:false, express_dias:null, recargo:0, tipos:[] });
  else cur.eliminado = true;
  touchC(cur); closeSheet(true); toast('Datos borrados');
};

/* ---------- RESUMEN ---------- */
$$('.dock button[data-t]').forEach(b => b.onclick = () => {
  $$('.dock button[data-t]').forEach(x=>x.classList.toggle('on', x===b));
  $('#tabLista').classList.toggle('hidden', b.dataset.t!=='Lista');
  $('#tabResumen').classList.toggle('hidden', b.dataset.t!=='Resumen');
  window.scrollTo(0,0); render();
});
function renderResumen(){
  const all = clientesEv(), con = all.filter(c=>total(c)>0);
  const T = con.reduce((a,c)=>a+total(c),0), P = con.reduce((a,c)=>a+Math.min(c.abono||0,total(c)),0);
  const ind = con.reduce((a,c)=>a+c.fotos_ind,0), grp = con.reduce((a,c)=>a+c.fotos_grup,0);
  const pct = T ? Math.round(P / T * 100) : 0;
  $('#kpis').innerHTML = `
    <div class="sum-hero">
      <div class="donut" style="--p:${pct}"><div><span>${pct}%</span><small>cobrado</small></div></div>
      <div style="flex:1;min-width:0;position:relative">
        <p class="sum-k">Total esperado</p>
        <p class="sum-v">${money(T)}</p>
        <div class="sum-split"><p class="c"><i></i>Cobrado<b>${money(P)}</b></p><p class="pnd"><i></i>Pendiente<b>${money(T-P)}</b></p></div>
      </div>
    </div>
    <div class="kpi-grid" style="margin-top:14px">${[
      ['Clientes', con.length], ['Con contacto', all.filter(c=>c.celular).length],
      ['Fotos individuales', ind], ['Fotos grupales', grp],
    ].map(([k,v]) => `<div class="kpi"><p class="k">${k}</p><p class="v">${v}</p></div>`).join('')}</div>`;
  const deb = con.filter(c=>saldo(c)>0);
  $('#deudores').innerHTML = deb.length ? deb.map(c=>`<li data-id="${c.id}">${avatar(c)}<span class="n">${esc(dispName(c))}</span><b>${money(saldo(c))}</b></li>`).join('') : '<li class="none">Nadie debe por ahora</li>';
  $('#debCount').textContent = deb.length ? `${deb.length} persona${deb.length>1?'s':''}` : '';
  const e = ev();
  $('#cfgNombre').value = e.nombre; $('#cfgFecha').value = e.fecha; $('#cfgDias').value = e.dias_entrega; $('#cfgPago').value = e.info_pago||'';
  $('#cfgEvento').innerHTML = Object.values(st.eventos).filter(x=>!x.eliminado).sort((a,b)=>b.fecha.localeCompare(a.fecha)).map(x=>`<option value="${x.id}" ${x.id===st.ev?'selected':''}>${esc(x.nombre)}</option>`).join('');
}
$('#deudores').addEventListener('click', e => { const li=e.target.closest('li[data-id]'); if (li) openSheet(li.dataset.id); });
$('#cfgNombre').onchange = e => { ev().nombre = e.target.value.trim()||ev().nombre; touchE(ev()); render(); };
$('#cfgFecha').onchange = e => { if (e.target.value) { ev().fecha = e.target.value; touchE(ev()); } };
$('#cfgDias').onchange = e => { ev().dias_entrega = Math.max(0, parseInt(e.target.value)||0); touchE(ev()); };
$('#cfgPago').onchange = e => { ev().info_pago = e.target.value.trim(); touchE(ev()); };
$('#cfgEvento').onchange = e => { st.ev = e.target.value; save(); render(); toast('Evento: ' + ev().nombre); };
$('#btnNuevo').onclick = () => {
  const nombre = $('#nvNombre').value.trim(); const lines = $('#nvLista').value.split('\n').map(s=>s.replace(/^\s*\d+[\.\)\-\s]+/,'').trim()).filter(Boolean);
  if (!nombre) return toast('Escribe el nombre del evento');
  const id = uid(), hoy = new Date(); const f = `${hoy.getFullYear()}-${String(hoy.getMonth()+1).padStart(2,'0')}-${String(hoy.getDate()).padStart(2,'0')}`;
  st.eventos[id] = { id, nombre, fecha:f, dias_entrega:ev().dias_entrega, info_pago:ev().info_pago, updated_at:now(), eliminado:false }; touchE(st.eventos[id]);
  lines.forEach((n,i) => { const c = blankCliente({ id:uid(), evento_id:id, orden:i+1, nombre:titleCase(n), de_lista:true, updated_at:now() }); st.clientes[c.id]=c; st.dirtyC.push(c.id); });
  st.ev = id; save(); scheduleSync(); $('#nvNombre').value=''; $('#nvLista').value=''; render(); toast(`Evento creado con ${lines.length} nombres`);
};
function pedirPin(){
  return new Promise(res => {
    const d = $('#dlgPin'), i = $('#pnIn'); i.value = ''; i.classList.remove('bad');
    d.classList.remove('hidden'); $('#dlgBg').classList.remove('hidden'); i.focus();
    const done = v => { d.classList.add('hidden'); $('#dlgBg').classList.add('hidden'); i.blur(); i.oninput = $('#pnNo').onclick = $('#dlgBg').onclick = null; res(v); };
    $('#pnNo').onclick = () => done(false); $('#dlgBg').onclick = () => done(false);
    i.oninput = () => { i.value = i.value.replace(/\D/g,'').slice(0,4); if (i.value.length < 4) return;
      if (i.value === st.pin) done(true);
      else { i.classList.add('bad','shake'); if (navigator.vibrate) navigator.vibrate(120); setTimeout(()=>{ i.classList.remove('shake'); i.value=''; }, 380); } };
  });
}
$('#btnReset').onclick = async () => { if (!(await pedirPin())) return; $('#dlgReset').classList.remove('hidden'); $('#dlgBg').classList.remove('hidden'); $('#dlgBg').onclick = closeReset; };
const closeReset = () => { $('#dlgReset').classList.add('hidden'); $('#dlgBg').classList.add('hidden'); $('#dlgBg').onclick = null; };
$('#rsNo').onclick = closeReset;
$('#dlgReset').addEventListener('click', async e => {
  const b = e.target.closest('.rs-opt'); if (!b) return;
  const todo = b.dataset.r === 'todo'; closeReset();
  const all = clientesEv();
  const ok = await confirmar(todo ? '¿Borrar todo?' : '¿Borrar los pedidos?',
    todo ? `Se borran celulares, fotos y pagos de ${all.length} personas. Esto no se puede deshacer.` : 'Se borran fotos, pagos y entregas de todos. Los celulares se conservan. Esto no se puede deshacer.',
    todo ? 'Borrar todo' : 'Borrar pedidos');
  if (!ok) return;
  for (const c of all) {
    Object.assign(c, { fotos_ind:0, fotos_grup:0, abono:0, metodo:null, entregado:false, registrado_at:null, wa_firma:null, editado:false, editando:false, express_dias:null, recargo:0, tipos:[] });
    if (todo) { c.celular = ''; c.nota = ''; if (!c.de_lista) c.eliminado = true; }
    touchC(c);
  }
  render(); toast(todo ? 'Listo: solo quedó la lista de nombres' : 'Listo: pedidos en cero');
});
const titleCase = s => s.toLowerCase().split(/\s+/).map((w,i)=>(i>0&&['de','la','del','los'].includes(w))?w:w[0].toUpperCase()+w.slice(1)).join(' ');
function tabla(){
  const rows = [['N°','Nombre','Celular','Fotos ind','Fotos grup','Total','Pagado','Debe','Método','Entrega','Entregadas','Nota']];
  clientesEv().filter(c=>total(c)>0||c.celular).forEach(c => rows.push([c.de_lista?c.orden:'+', c.nombre, c.celular, c.fotos_ind, c.fotos_grup, total(c), c.abono||0, saldo(c), c.metodo||'', total(c)?entregaDate(c).toLocaleDateString('es-CO'):'', c.entregado?'Sí':'No', c.nota||'']));
  return rows;
}
$('#btnCsv').onclick = () => {
  const csv = '\ufeff' + tabla().map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  a.download = `${ev().nombre.replace(/[^\w\- ]+/g,'').trim()||'fotos'}.csv`; document.body.appendChild(a); a.click(); a.remove();
};
$('#btnCopy').onclick = async () => {
  const txt = tabla().map(r=>r.join('\t')).join('\n');
  try { await navigator.clipboard.writeText(txt); toast('Tabla copiada. Pégala en Excel'); }
  catch { toast('No se pudo copiar en este navegador'); }
};
$('#btnSync').onclick = async () => { lastErr=null; await sync(); toast(lastErr ? 'Sin conexión. Se subirá luego' : 'Sincronizado'); };
$('#btnLock').onclick = lock;
$('#btnLockTop').onclick = lock;
$('#dockInfo').onclick = showInfo;

/* ---------- toast ---------- */
let tt; function toast(m){ const t=$('#toast'); t.textContent=m; t.classList.remove('hidden'); clearTimeout(tt); tt=setTimeout(()=>t.classList.add('hidden'),2200); }

/* ---------- boot ---------- */
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const had = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloaded && !sheetOpen) { reloaded = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js', { updateViaCache:'none' }).then(r => r.update()).catch(()=>{});
}
/* ---------- DÍA DE EDICIÓN ---------- */
function longPress(el, sel, fn, ms=550){
  let t = null, fired = false, sx = 0, sy = 0;
  el.addEventListener('pointerdown', e => { const tg = sel ? e.target.closest(sel) : el; if (!tg) return; fired = false; sx = e.clientX; sy = e.clientY;
    clearTimeout(t); t = setTimeout(() => { fired = true; if (navigator.vibrate) navigator.vibrate(30); fn(tg); }, ms); });
  el.addEventListener('pointermove', e => { if (Math.abs(e.clientX-sx) > 10 || Math.abs(e.clientY-sy) > 10) clearTimeout(t); });
  ['pointerup','pointercancel','pointerleave'].forEach(n => el.addEventListener(n, () => clearTimeout(t)));
  el.addEventListener('contextmenu', e => { if (!sel || e.target.closest(sel)) e.preventDefault(); });
  el.addEventListener('click', e => { if (fired) { fired = false; e.stopPropagation(); e.preventDefault(); } }, true);
}
function openEdit(){ sess.set('mode','edit'); showScreen('edit'); renderEdit(); }
function closeEdit(){ sess.del('mode'); showScreen('app'); render(); }
longPress($('#evName').parentElement, null, () => { openEdit(); toast('Día de edición'); }, 800);
$('#edBack').onclick = closeEdit;
$('#edLock').onclick = lock;
let edF = 'pend';
$('#edChips').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { edF = b.dataset.f; renderEdit(); } });
const grupo = c => c.editando && !c.editado ? -1 : c.express_dias ? 0 : saldo(c) === 0 ? 1 : (c.abono||0) > 0 ? 2 : 3;
const GRUPOS = ['Exprés','Pagaron todo','Abonaron','Sin pago'];
const dia0 = d => { const x = new Date(d); x.setHours(0,0,0,0); return x; };
const diasHasta = d => Math.round((dia0(d) - dia0(new Date())) / 864e5);
const DS=['dom','lun','mar','mié','jue','vie','sáb'], MS=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const fmtCorto = d => `${DS[d.getDay()]} ${d.getDate()} ${MS[d.getMonth()]}`;
function venceTxt(c){
  const d = entregaDate(c), n = diasHasta(d);
  if (c.editado) return `<span>${fmtCorto(d)}</span>`;
  if (n < 0) return `<span class="late">Vencida · ${fmtCorto(d)}</span>`;
  if (n === 0) return `<span class="late">Vence hoy</span>`;
  if (n === 1) return `<span class="soon">Vence mañana</span>`;
  return `<span>Vence ${fmtCorto(d)}</span>`;
}
function renderEdit(){
  const e = ev(); $('#edEv').textContent = e.nombre;
  const ped = clientesEv().filter(c => base(c) > 0)
    .sort((a,b) => grupo(a)-grupo(b) || (grupo(a)===0 ? entregaDate(a)-entregaDate(b) : 0) || (a.registrado_at||'').localeCompare(b.registrado_at||''));
  const done = ped.filter(c => c.editado).length;
  $('#edDone').textContent = done; $('#edTot').textContent = ped.length;
  $('#edBar').style.width = ped.length ? (done/ped.length*100) + '%' : '0';
  const gen = new Date(e.fecha + 'T12:00:00'); gen.setDate(gen.getDate() + (Number(e.dias_entrega)||0));
  const n = diasHasta(gen);
  $('#edDue').textContent = `Entrega ${fmtCorto(gen)} · ` + (n > 1 ? `faltan ${n} días` : n === 1 ? 'mañana' : n === 0 ? 'hoy' : `hace ${-n} día${n===-1?'':'s'}`);
  const cnt = { pend: ped.filter(c=>!c.editado).length, done, all: ped.length };
  $$('#edChips button').forEach(b => { b.classList.toggle('on', b.dataset.f===edF); b.querySelector('b').textContent = cnt[b.dataset.f]; });
  let rows = edF === 'pend' ? ped.filter(c=>!c.editado) : edF === 'done' ? ped.filter(c=>c.editado) : [...ped.filter(c=>!c.editado), ...ped.filter(c=>c.editado)];
  const ul = $('#edList');
  if (!rows.length) { ul.innerHTML = `<li class="empty">${!ped.length ? 'Todavía no hay pedidos de fotos' : edF==='pend' ? 'Todo editado. Buen trabajo.' : 'Aún no has marcado ninguna'}</li>`; return; }
  let html = '', last = null;
  for (const c of rows) {
    const g = c.editado && edF === 'all' ? 'ed' : grupo(c);
    if (g !== last && edF !== 'done') {
      const k = rows.filter(x => (x.editado && edF==='all' ? 'ed' : grupo(x)) === g).length;
      html += g === -1 ? `<li class="ed-sec ing"><svg class="ic"><use href="#i-pen"/></svg>Editando ahora <b>${k}</b></li>` : g === 0 ? `<li class="ed-sec x"><svg class="ic"><use href="#i-bolt"/></svg>Exprés <b>${k}</b></li>` : `<li class="ed-sec">${g==='ed'?'Editadas':GRUPOS[g]} <b>${k}</b></li>`;
      last = g;
    }
    const parts = []; if (c.fotos_ind) parts.push(`${c.fotos_ind} ind`); if (c.fotos_grup) parts.push(`${c.fotos_grup} grup`);
    const xp = c.express_dias ? `<span class="xp-tag"><svg class="ic"><use href="#i-bolt"/></svg>${c.express_dias} d</span><i class="dot"></i>` : '';
    const ing = c.editando && !c.editado;
    html += `<li class="item ord${c.editado?' done':''}${c.express_dias?' xp':''}${ing?' ing':''}" data-id="${c.id}">${avatar(c, c.editado)}<div class="m"><div class="nm"><span class="t">${esc(dispName(c))}</span></div><div class="sub">${xp}<span>${parts.join(' · ')}</span><i class="dot"></i>${venceTxt(c)}</div></div><button class="ed-chk${c.editado?' on':ing?' ing':''}" data-chk="${c.id}" aria-label="${c.editado?'Volver a en cola':ing?'Marcar lista':'Empezar a editar'}"><svg class="ic"><use href="${ing?'#i-pen':'#i-check'}"/></svg></button></li>`;
  }
  ul.innerHTML = html;
}
$('#edList').addEventListener('click', e => {
  const k = e.target.closest('[data-chk]');
  if (k) { const c = st.clientes[k.dataset.chk]; const e0 = edEstado(c); setEdEstado(c, e0 === 'cola' ? 'editando' : e0 === 'editando' ? 'listas' : 'cola');
    if (navigator.vibrate) navigator.vibrate(15); renderEdit(); toast(`${primerNombre(c)} · ${({cola:'en cola',editando:'editando',listas:'listas'})[edEstado(c)]}`); return; }
  const li = e.target.closest('.item'); if (li) openEd(li.dataset.id);
});
longPress($('#edList'), '.item', li => openExp(st.clientes[li.dataset.id]));

const edEstado = c => c.editado ? 'listas' : c.editando ? 'editando' : 'cola';
function setEdEstado(c, e){ c.editado = e === 'listas'; c.editando = e === 'editando'; touchC(c); }
function openEd(id){
  edCur = st.clientes[id]; edOpen = true;
  $('#edSheet').classList.remove('hidden'); $('#edSheetBg').classList.remove('hidden'); $('#edSheet').scrollTop = 0;
  paintEd();
}
function paintEd(){
  const c = edCur, t = total(c), s = saldo(c);
  const a = $('#esAvatar'); a.className = 'av sh-avatar g' + hue(c.id); a.textContent = initials(c);
  $('#esNombre').textContent = dispName(c);
  const parts = []; if (c.fotos_ind) parts.push(`${c.fotos_ind} individual${c.fotos_ind>1?'es':''}`); if (c.fotos_grup) parts.push(`${c.fotos_grup} grupal${c.fotos_grup>1?'es':''}`);
  $('#esSub').textContent = parts.join(' · ') + (c.celular ? ' · ' + fmtCel(c.celular) : '');
  $('#esTotal').textContent = money(t); $('#esAbono').textContent = money(c.abono||0);
  const se = $('#esSaldo'); se.textContent = money(s); se.className = s ? 'neg' : 'zero';
  $('#esEntrega').textContent = fmtDate(entregaDate(c));
  $('#esPago').textContent = !s ? 'Pagó todo' + (c.metodo ? ' · ' + c.metodo : '') : c.abono ? 'Abonó ' + money(c.abono) : 'Sin pago';
  $('#esExp').classList.toggle('hidden', !c.express_dias);
  if (c.express_dias) $('#esExpTxt').textContent = `${c.express_dias} día${c.express_dias>1?'s':''} · recargo ${money(c.recargo||0)}`;
  $$('#esSeg button').forEach(b => b.classList.toggle('on', b.dataset.e === edEstado(c))); $('#esEntregado').checked = !!c.entregado;
  const etp = tiposDe(c); $('#esTiposW').classList.toggle('hidden', !etp.length); $('#esTipos').innerHTML = etp.map(k => `<span>${TIPOS[k]}</span>`).join('');
  $('#esNotaW').classList.toggle('hidden', !(c.nota||'').trim()); $('#esNota').textContent = c.nota || '';
  const wa = $('#esWa'), cel = celD(c);
  wa.classList.toggle('dis', !celOk(c));
  wa.querySelector('span').textContent = celOk(c) ? 'Avisar que están listas' : 'Sin celular';
  if (celOk(c)) wa.href = `https://wa.me/${cel.length===10?'57'+cel:cel}?text=${encodeURIComponent(msgListas(c))}`;
}
function msgListas(c){
  const s = saldo(c);
  let m = `Hola ${primerNombre(c)}, tus fotos de grado (${ev().nombre}) ya están listas.`;
  m += s ? `\n\nPendiente por pagar: ${money(s)}. Se entregan con el pago completo.` : `\n\nYa están pagadas. Coordinemos la entrega.`;
  return m;
}
function closeEd(){ edOpen = false; edCur = null; $('#edSheet').classList.add('hidden'); $('#edSheetBg').classList.add('hidden'); renderEdit(); }
$('#esClose').onclick = closeEd; $('#edSheetBg').onclick = closeEd;
$('#esSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; setEdEstado(edCur, b.dataset.e); paintEd(); });
$('#esEntregado').onchange = e => { edCur.entregado = e.target.checked; touchC(edCur); };
$('#esWa').addEventListener('click', e => { if ($('#esWa').classList.contains('dis')) e.preventDefault(); });
$('#esExpEdit').onclick = () => openExp(edCur);

/* exprés (oculto: mantener presionada una persona) — cuenta regresiva con "Acelerar 1 día" */
let exC = null, exK = 0, exManual = false;
const PCT = [0, .3, .5];
const r1000 = v => Math.max(5000, Math.round(v/1000)*1000);
const stdDias = () => Number(ev().dias_entrega) || 4;
const maxK = () => Math.min(2, Math.max(0, stdDias() - 2));
const sugerido = (c, k) => k ? r1000(base(c) * PCT[k]) : 0;
const baseDate = c => new Date(c.registrado_at || (ev().fecha + 'T12:00:00'));
function openExp(c){
  exC = c; exManual = false;
  exK = c.express_dias ? Math.max(1, Math.min(maxK(), stdDias() - c.express_dias)) : 0;
  if (!maxK()) return toast('La entrega ya es muy corta para acelerar');
  $('#exS').textContent = `${dispName(c)} · pedido ${money(base(c))}`;
  $('#exIn').value = c.express_dias ? (c.recargo||0).toLocaleString('es-CO') : '';
  if (c.express_dias) exManual = (c.recargo||0) !== sugerido(c, exK);
  $('#exOff').classList.toggle('hidden', !c.express_dias);
  $('#dlgExp').classList.remove('hidden'); $('#dlgBg').classList.remove('hidden'); $('#dlgBg').onclick = closeExp;
  paintExp(false);
}
function paintExp(anim){
  const c = exC, std = stdDias(), dias = std - exK, b0 = baseDate(c);
  const ent = new Date(b0); ent.setDate(ent.getDate() + dias);
  const falta = Math.max(0, diasHasta(ent));
  const nb = $('#exDias'); nb.textContent = falta; $('#exDiasL').textContent = falta === 1 ? 'día' : 'días';
  if (anim) { nb.classList.remove('pop'); void nb.offsetWidth; nb.classList.add('pop'); }
  $('#exFecha').textContent = (falta === 0 ? 'se entrega hoy · ' : 'para la entrega · ') + fmtDate(ent) + (exK ? '' : ' · normal');
  const hoy = diasHasta(b0) * -1;
  let h = '';
  for (let d = 0; d <= std; d++) {
    const dt = new Date(b0); dt.setDate(dt.getDate() + d);
    const cls = d === dias ? 'on' : d > dias ? 'skip' : d <= hoy ? 'past' : '';
    const ic = d === dias ? '<svg class="ic"><use href="#i-cam"/></svg>' : d === 0 ? '' : '';
    h += `<div class="xp-d ${cls}${d===std?' std':''}"><i>${ic}</i><small>${d === hoy ? 'Hoy' : DS[dt.getDay()]}</small></div>`;
  }
  const w = std ? (dias / std) : 0;
  $('#exTrack').innerHTML = `<span class="xp-fill" style="width:calc((100% - 28px) * ${w})"></span>` + h;
  if (!exManual) $('#exIn').value = exK ? sugerido(c, exK).toLocaleString('es-CO') : '0';
  const v = Number($('#exIn').value.replace(/\D/g,''))||0;
  $('#exNew').textContent = money(base(c) + (exK ? v : 0));
  $('#exGo').disabled = exK >= maxK(); $('#exUndo').disabled = exK <= 0;
  $('#exGo span').textContent = exK >= maxK() ? 'Máximo exprés' : 'Acelerar 1 día';
  $('#exYes').textContent = !exK ? (c.express_dias ? 'Quitar exprés' : 'Cerrar') : c.express_dias ? 'Guardar' : 'Activar';
}
function closeExp(){ $('#dlgExp').classList.add('hidden'); $('#dlgBg').classList.add('hidden'); $('#dlgBg').onclick = null; exC = null; }
$('#exGo').onclick = () => { if (exK < maxK()) { exK++; exManual = false; if (navigator.vibrate) navigator.vibrate(20); paintExp(true); } };
$('#exUndo').onclick = () => { if (exK > 0) { exK--; exManual = false; paintExp(true); } };
$('#exIn').addEventListener('input', e => { const d = e.target.value.replace(/\D/g,''); e.target.value = d ? Number(d).toLocaleString('es-CO') : ''; exManual = true; paintExp(false); });
$('#exNo').onclick = closeExp;
function quitarExp(c){ c.express_dias = null; c.recargo = 0; if (c.abono > total(c)) c.abono = total(c); touchC(c); }
$('#exYes').onclick = () => {
  const c = exC;
  if (!exK) { const had = !!c.express_dias; if (had) quitarExp(c); closeExp(); if (edOpen) paintEd(); renderEdit(); if (had) toast('Exprés quitado'); return; }
  const v = Number($('#exIn').value.replace(/\D/g,''))||0, wasPaid = saldo(c) === 0, dias = stdDias() - exK;
  c.express_dias = dias; c.recargo = v; touchC(c); closeExp();
  if (edOpen) paintEd(); renderEdit();
  toast(`Exprés · entrega en ${dias} días` + (wasPaid && saldo(c) ? ` · ahora debe ${money(saldo(c))}` : ''));
};
$('#exOff').onclick = () => { const c = exC; quitarExp(c); closeExp(); if (edOpen) paintEd(); renderEdit(); toast('Exprés quitado'); };

/* ---------- consulta pública del cliente ---------- */
const PASOS = [['cola','En cola'],['editando','Editando'],['listas','Listas'],['entregadas','Entregadas']];
async function consultar(){
  const d = $('#stCel').value.replace(/\D/g,''), out = $('#stRes');
  if (d.length < 10) { out.innerHTML = '<p class="st-none">Escribe los 10 dígitos de tu celular.</p>'; return; }
  $('#stGo').disabled = true; out.innerHTML = '<p class="st-none">Consultando…</p>';
  try {
    const r = await rpc('fg_estado', { p_cel: d });
    if (!r || !r.length) { out.innerHTML = '<p class="st-none">No encontramos un pedido con ese número. Revisa que sea el mismo que diste en la toma.</p>'; return; }
    out.innerHTML = r.map(p => {
      const idx = PASOS.findIndex(x => x[0] === p.estado);
      const steps = PASOS.map(([k,l],i) => `<div class="${i < idx || (i === idx && (k === 'listas' || k === 'entregadas')) ? 'ok' : i === idx ? 'now' : ''}"><i></i><span>${l}</span></div>`).join('');
      const f = fmtDate(new Date(p.entrega + 'T12:00:00'));
      const fotos = [p.fotos_ind ? `${p.fotos_ind} individual${p.fotos_ind>1?'es':''}` : '', p.fotos_grup ? `${p.fotos_grup} grupal${p.fotos_grup>1?'es':''}` : ''].filter(Boolean).join(' y ');
      const msg = p.estado === 'cola' ? (p.antes > 0 ? `Tus fotos están en fila para edición. Hay <b>${p.antes}</b> pedido${p.antes>1?'s':''} antes del tuyo.` : `Tus fotos son las <b>siguientes</b> en edición.`) + ` Entrega: <b>${f}</b>.`
        : p.estado === 'editando' ? `Tus fotos se están <b>editando ahora</b>. Entrega: <b>${f}</b>.`
        : p.estado === 'listas' ? `¡Tus fotos <b>ya están listas</b>!` : `Tus fotos ya fueron <b>entregadas</b>. Gracias.`;
      const nm = primerNombre({ nombre: p.nombre, de_lista: p.de_lista });
      return `<div class="st-r"><p class="st-hi">Hola ${esc(nm)}</p><p class="st-ev">${esc(p.evento)} · ${fotos}${p.express ? ' · exprés' : ''}</p><div class="st-steps">${steps}</div><p class="st-msg">${msg}</p>${p.saldo > 0 && p.estado !== 'entregadas' ? `<p class="st-debe">Pendiente por pagar: ${money(p.saldo)}. Se entregan con el pago completo.</p>` : ''}</div>`;
    }).join('');
  } catch { out.innerHTML = '<p class="st-none">Sin conexión. Intenta de nuevo en un momento.</p>'; }
  finally { $('#stGo').disabled = false; }
}
$('#stGo').onclick = consultar;
$('#stCel').addEventListener('input', e => { const d = e.target.value.replace(/\D/g,'').slice(0,10); e.target.value = fmtCel(d); if (d.length === 10) { e.target.blur(); consultar(); } });
$('#stCel').addEventListener('keydown', e => { if (e.key === 'Enter') consultar(); });

/* ---------- temas (oculto: mantener presionado "Lista") ---------- */
const TEMAS = [
  ['atardecer','Atardecer','Coral cálido · el original','linear-gradient(135deg,#ffb672,#ff7d55,#f2557c)'],
  ['grafito','Grafito','Gris carbón','linear-gradient(135deg,#9aa0a8,#6b717b,#464a52)'],
  ['acero','Acero','Azul pizarra apagado','linear-gradient(135deg,#a3b4c6,#6e849c,#4b5f76)'],
  ['salvia','Salvia','Verde grisáceo','linear-gradient(135deg,#aebba6,#7f9278,#5b6d55)'],
  ['arena','Arena','Bronce suave','linear-gradient(135deg,#cdb9a1,#a48b6f,#7a6450)'],
  ['vino','Vino','Borgoña apagado','linear-gradient(135deg,#b9939a,#8a5c66,#653f48)'],
  ['vinotinto','Vinotinto','Rojo vino intenso','linear-gradient(135deg,#c4505f,#9c2236,#6f1424)'],
];
const temaAct = () => { const t = store.get('fg_theme'); return TEMAS.some(x=>x[0]===t) ? t : 'atardecer'; };
function setTema(id){ if (id === 'atardecer') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = id; store.set('fg_theme', id); paintTemas(); }
function paintTemas(){
  const t = temaAct();
  $('#thList').innerHTML = TEMAS.map(([id,n,d,g]) => `<button class="th-opt${id===t?' on':''}" data-th="${id}"><span class="th-sw" style="background:${g}"></span><b>${n}<small>${d}</small></b><span class="th-ok"><svg class="ic"><use href="#i-check"/></svg></span></button>`).join('');
}
function openTemas(){ paintTemas(); $('#dlgTheme').classList.remove('hidden'); $('#dlgBg').classList.remove('hidden'); $('#dlgBg').onclick = closeTemas; }
function closeTemas(){ $('#dlgTheme').classList.add('hidden'); $('#dlgBg').classList.add('hidden'); $('#dlgBg').onclick = null; }
$('#thList').addEventListener('click', e => { const b = e.target.closest('[data-th]'); if (b) { setTema(b.dataset.th); if (navigator.vibrate) navigator.vibrate(10); } });
$('#thClose').onclick = closeTemas;
longPress($('.dock button[data-t="Lista"]'), null, openTemas, 600);

/* ---------- BOOT ---------- */
if (location.hash === '#estado') { showInfo(); setTimeout(() => $('#estado').scrollIntoView({ behavior:'smooth', block:'center' }), 150); }
else if (sess.get('ok') && st.pin) { openApp(); sync(); } else showScreen('lock');
})();
