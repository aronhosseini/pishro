// سازگار با فایرفاکس (browser.*) و کروم (chrome.*)
const api = globalThis.browser || globalThis.chrome;
const $ = id => document.getElementById(id);

// حالت پین‌شده: همین صفحه داخل یک iframe کنار صفحه‌ی سایت باز شده است
const PINNED = new URLSearchParams(location.search).has('pinned');
if (PINNED) document.body.classList.add('pinned');
let PARENT_ORIGIN = '*';
try { PARENT_ORIGIN = new URL(document.referrer).origin; if (PARENT_ORIGIN === 'null') PARENT_ORIGIN = '*'; } catch (e) {}
const pending = new Map(); let seq = 0;
window.addEventListener('message', e => {
  const d = e.data;
  if (e.source !== parent || !d || !d.__pishroReply || !pending.has(d.id)) return;
  pending.get(d.id)(d.reply); pending.delete(d.id);
});
function bridge(msg, fallback) {
  return new Promise(res => {
    const id = ++seq;
    pending.set(id, r => res(r || { status: fallback || '⚠️ فرم سفارش/عمق بازار در این صفحه پیدا نشد (صفحه معاملات سهم را باز کنید).' }));
    parent.postMessage({ __pishro: 1, id, msg }, PARENT_ORIGIN);
    setTimeout(() => { if (pending.has(id)) { pending.get(id)(null); pending.delete(id); } }, 2000);
  });
}

// ---- تم روشن / تاریک ----
function applyTheme(t) {
  document.documentElement.setAttribute('data-theme', t);
  $('theme').textContent = t === 'dark' ? '☀️' : '🌙';
}
$('theme').onclick = async () => {
  const t = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  applyTheme(t);
  await api.storage.local.set({ theme: t });   // محتوای صفحه سایت هم از همین مقدار پیروی می‌کند
};

const PERSIAN = '۰۱۲۳۴۵۶۷۸۹', ARABIC = '٠١٢٣٤٥٦٧٨٩';
const digits = s => String(s)
  .replace(/[۰-۹]/g, d => PERSIAN.indexOf(d))
  .replace(/[٠-٩]/g, d => ARABIC.indexOf(d))
  .replace(/\D/g, '');
const toNum = s => Number(digits(s) || 0);
const fmt = n => (n ? Number(n).toLocaleString('en-US') : '');

// ---- جداکننده‌ی هزارگان هنگام تایپ ----
function bindFormat(el) {
  el.addEventListener('input', () => {
    const pos = el.selectionStart;
    const before = digits(el.value.slice(0, pos)).length;
    el.value = fmt(toNum(el.value));
    // بازگرداندن مکان‌نما بر اساس تعداد رقم‌های قبل از آن
    let seen = 0, np = el.value.length;
    if (before === 0) np = 0;
    else for (let i = 0; i < el.value.length; i++) {
      if (/\d/.test(el.value[i]) && ++seen === before) { np = i + 1; break; }
    }
    el.setSelectionRange(np, np);
  });
}
['vol', 'price', 'qty', 'dtotal', 'dpos', 'bprice', 'bqty'].forEach(id => bindFormat($(id)));

async function tab() { return (await api.tabs.query({ active: true, currentWindow: true }))[0]; }

async function send(msg, fallback) {
  if (PINNED) return bridge(msg, fallback);
  const t = await tab();
  try { await api.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, files: ['content.js'] }); }
  catch (e) { return { status: '❌ این تب مجاز نیست؛ صفحه‌ی online.pishrobroker.ir را باز کنید.' }; }
  try { const r = await api.tabs.sendMessage(t.id, msg); if (r) return r; throw 0; }
  catch (e) { return { status: fallback || '⚠️ فرم سفارش/عمق بازار در این صفحه پیدا نشد (صفحه معاملات سهم را باز کنید).' }; }
}

function cfg() {
  const volume = toNum($('vol').value), price = toNum($('price').value);
  if (!volume || !price) { show({ status: '⚠️ حجم و قیمت را درست وارد کنید.' }); return null; }
  const qty = $('qty').value.trim() ? toNum($('qty').value) : 0;
  api.storage.local.set({ vol: $('vol').value, price: $('price').value, qty: $('qty').value });
  return { volume, price, qty, autoConfirm: true };
}

$('start').onclick = async () => { const c = cfg(); if (c) show(await send({ type: 'start', ...c })); };
$('stop').onclick = async () => show(await send({ type: 'stop' }));
$('test').onclick = async () => { const c = cfg(); if (c) show(await send({ type: 'test', ...c })); };
$('clear').onclick = async () => {
  await send({ type: 'clear' });
  ['vol', 'price', 'qty'].forEach(id => $(id).value = '');
  await api.storage.local.remove(['vol', 'price', 'qty']);
  show({ status: 'پاکسازی شد؛ پایش متوقف و پیام صفحه حذف شد.' });
};

function show(r, id) {
  const el = $(id || 'status'), t = (r && r.status) || '—';
  el.textContent = t;
  el.className = t.startsWith('✅') ? 'ok' : t.startsWith('❌') ? 'err' : t.startsWith('⚠️') ? 'warn' : '';
}

// ---- پین: باز کردن پنل ثابت کنار صفحه (با کلیک روی جاهای دیگر بسته نمی‌شود) ----
if (PINNED) { $('pin').textContent = '↩'; $('pin').title = 'برگرداندن به حالت پاپ‌آپ (خروج از پین)'; }
$('pin').onclick = async () => {
  if (PINNED) { await send({ type: 'unpin' }); return; }
  const r = await send({ type: 'pin' });
  if (r && r.pinned) window.close();
  else show({ status: '⚠️ پین نشد؛ صفحه‌ی online.pishrobroker.ir را باز کنید.' });
};

// ---- تب‌ها ----
let activeTab = 'sell';
const TABS = ['sell', 'del', 'buy'];
function setTab(t) {
  activeTab = t;
  TABS.forEach(x => {
    $('t-' + x).classList.toggle('active', x === t);
    $('p-' + x).classList.toggle('active', x === t);
  });
  api.storage.local.set({ tab: t });
}
TABS.forEach(x => { $('t-' + x).onclick = () => setTab(x); });

// ---- حذف سفارش ----
const DEL_FALLBACK = '⚠️ لیست سفارشات باز/عمق بازار در این صفحه پیدا نشد (صفحه معاملات را باز کنید).';
const dshow = r => show(r, 'dstatus');

function dcfg() {
  const symbol = $('dsym').value.trim(), total = toNum($('dtotal').value), pos = toNum($('dpos').value);
  if (!symbol || !total || !pos) { dshow({ status: '⚠️ نام نماد، حجم کل صف و جایگاه حجمی را وارد کنید.' }); return null; }
  api.storage.local.set({ dsym: $('dsym').value, dtotal: $('dtotal').value, dpos: $('dpos').value });
  return { symbol, total, pos, autoConfirm: true };
}
$('dstart').onclick = async () => { const c = dcfg(); if (c) dshow(await send({ type: 'del_start', ...c }, DEL_FALLBACK)); };
$('dstop').onclick = async () => dshow(await send({ type: 'del_stop' }, DEL_FALLBACK));
$('dtest').onclick = async () => { const c = dcfg(); if (c) dshow(await send({ type: 'del_test', ...c }, DEL_FALLBACK)); };
$('dclear').onclick = async () => {
  await send({ type: 'del_clear' }, DEL_FALLBACK);
  ['dsym', 'dtotal', 'dpos'].forEach(id => $(id).value = '');
  await api.storage.local.remove(['dsym', 'dtotal', 'dpos']);
  dshow({ status: 'پاکسازی شد؛ پایش حذف متوقف و پیام صفحه حذف شد.' });
};

// ---- سرخط صف: قیمت و حجم ردیف اول + تعداد دارایی ----
let lastAssets = null, lastExtra = {};
async function refreshHead() {
  const r = await send({ type: 'head' }, '');
  const h = r && r.head ? r.head : null;
  lastAssets = r && r.assets ? r.assets : null;
  lastExtra = r ? { maxPrice: r.maxPrice, maxQty: r.maxQty, clock: r.clock } : {};
  const a = lastAssets ? ` | دارایی: ${fmt(lastAssets)}` : '';
  $('head').textContent = (h ? `سرخط صف ${h.side}: قیمت ${fmt(h.price)} | حجم ${fmt(h.volume)}` : 'سرخط صف: —') + a +
    (h || a ? '  — دکمه ⤓ = پر کردن' : '');
  $('dhead').textContent = h && h.total != null ? `حجم کل صف الان: ${fmt(h.total)}  — دکمه ⤓ = پر کردن` : 'حجم کل صف: —';
  const ex = lastExtra || {};
  $('bhead').textContent = (ex.maxPrice || ex.maxQty || ex.clock)
    ? `قیمت سبز: ${ex.maxPrice ? fmt(ex.maxPrice) : '—'} | آستانه حجم: ${ex.maxQty ? fmt(ex.maxQty) : '—'} | ساعت سایت: ${ex.clock || '—'}  — دکمه ⤓ = پر کردن`
    : 'سرخط: —';
  return h;
}
// ⤓ روی کادر قیمت یا حجم: هر دو را از سرخط پر می‌کند (تایپ دستی هم آزاد است)
async function fillFromHead() {
  const h = await refreshHead();
  if (!h) { show({ status: '⚠️ سرخط صف پیدا نشد (صفحه معاملات را باز کنید).' }); return; }
  $('price').value = fmt(h.price);
  $('vol').value = fmt(h.volume);
}
$('price').addEventListener('dblclick', fillFromHead);
$('vol').addEventListener('dblclick', fillFromHead);
$('qty').addEventListener('dblclick', async () => {
  await refreshHead();
  if (lastAssets) $('qty').value = fmt(lastAssets);
  else show({ status: '⚠️ تعداد دارایی پیدا نشد (صفحه معاملات را باز کنید).' });
});
$('dtotal').addEventListener('dblclick', async () => {
  const h = await refreshHead();
  if (h && h.total != null) $('dtotal').value = fmt(h.total);
  else dshow({ status: '⚠️ حجم کل صف پیدا نشد.' });
});

// ---- خرید سرخط (اتوکلیکر) ----
const BUY_FALLBACK = '⚠️ فرم سفارش در این صفحه پیدا نشد (صفحه معاملات را باز کنید).';
const bshow = r => show(r, 'bstatus');

function buyCfg() {
  const price = toNum($('bprice').value), qty = toNum($('bqty').value);
  const ms = $('bms').value.trim() ? toNum($('bms').value) : 100;
  if (!price || !qty) { bshow({ status: '⚠️ قیمت و حجم هر سفارش را وارد کنید.' }); return null; }
  if (ms < 100) { bshow({ status: '⚠️ سرعت کلیکر حداقل ۱۰۰ میلی‌ثانیه است.' }); return null; }
  api.storage.local.set({ bprice: $('bprice').value, bqty: $('bqty').value, bms: $('bms').value, btime: $('btime').value });
  return { price, qty, ms, time: $('btime').value.trim() };
}
$('bstart').onclick = async () => { const c = buyCfg(); if (c) bshow(await send({ type: 'buy_start', ...c }, BUY_FALLBACK)); };
$('bnow').onclick = async () => { const c = buyCfg(); if (c) bshow(await send({ type: 'buy_now', ...c }, BUY_FALLBACK)); };
$('bstop').onclick = async () => bshow(await send({ type: 'buy_stop' }, BUY_FALLBACK));
$('bclear').onclick = async () => {
  await send({ type: 'buy_clear' }, BUY_FALLBACK);
  ['bprice', 'bqty', 'bms', 'btime'].forEach(id => $(id).value = '');
  await api.storage.local.remove(['bprice', 'bqty', 'bms', 'btime']);
  bshow({ status: 'پاکسازی شد؛ کلیکر متوقف و پیام صفحه حذف شد.' });
};
$('bprice').addEventListener('dblclick', async () => {
  await refreshHead();
  if (lastExtra && lastExtra.maxPrice) $('bprice').value = fmt(lastExtra.maxPrice);
  else bshow({ status: '⚠️ قیمت سبز (#btnSetMaxPrice) پیدا نشد.' });
});
$('bqty').addEventListener('dblclick', async () => {
  await refreshHead();
  if (lastExtra && lastExtra.maxQty) $('bqty').value = fmt(lastExtra.maxQty);
  else bshow({ status: '⚠️ آستانه حجم (#stock_MaxQOrder) پیدا نشد.' });
});
$('btime').addEventListener('dblclick', async () => {
  await refreshHead();
  if (lastExtra && lastExtra.clock) $('btime').value = lastExtra.clock;
  else bshow({ status: '⚠️ ساعت سایت پیدا نشد.' });
});

(async () => {
  if (PINNED) {
    const i = await send({ type: 'info' }, '');
    $('tabinfo').textContent = 'پنل پین‌شده: ' + ((i && i.title) || '');
  } else {
    const t0 = await tab();
    $('tabinfo').textContent = 'تب فعلی: ' + (t0.title || '').replace(/^🤖 /, '');
  }
  const s = await api.storage.local.get(['vol', 'price', 'qty', 'theme', 'dsym', 'dtotal', 'dpos', 'tab', 'bprice', 'bqty', 'bms', 'btime']);
  applyTheme(s.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  $('vol').value = fmt(toNum(s.vol || '')); $('price').value = fmt(toNum(s.price || ''));
  $('qty').value = fmt(toNum(s.qty || ''));
  $('dsym').value = s.dsym || ''; $('dtotal').value = fmt(toNum(s.dtotal || ''));
  $('dpos').value = fmt(toNum(s.dpos || ''));
  $('bprice').value = fmt(toNum(s.bprice || '')); $('bqty').value = fmt(toNum(s.bqty || ''));
  $('bms').value = s.bms || '100'; $('btime').value = s.btime || '';
  setTab(TABS.includes(s.tab) ? s.tab : 'sell');
  // پیش‌فرض: اگر پایش فروش فعال نیست، قیمت از سرخط صف خودکار پر می‌شود
  const st = await send({ type: 'status' });
  show(st);
  const h0 = await refreshHead();
  if (h0 && !(st && st.active)) $('price').value = fmt(h0.price);

  const poll = async () => {
    if (activeTab === 'sell') show(await send({ type: 'status' }));
    else if (activeTab === 'del') dshow(await send({ type: 'del_status' }, DEL_FALLBACK));
    else bshow(await send({ type: 'buy_status' }, BUY_FALLBACK));
    refreshHead();
  };
  setInterval(poll, 1000);
})();
