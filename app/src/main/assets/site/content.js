(() => {
  if (/^(chrome|moz)-extension:$/.test(location.protocol)) return;
  if (window.__pishroSeller) return;
  window.__pishroSeller = true;

  // ---- state: فروش شرطی ----
  let cfg = null, status = 'آماده', lastSeen = 0, fired = false;
  // ---- state: حذف سفارش ----
  let dcfg = null, dStatus = 'آماده', dfired = false, dSeen = false, dLast = 0;
  // ---- state: خرید سرخط (اتوکلیکر) ----
  let bcfg = null, bStatus = 'آماده', bState = 'idle', bClicks = 0, bBusy = false, bShow = false, bLastSec = -1, bTickR = null, bWaitR = null, bBaseline = null;

  const toNum = s => {
    if (s == null) return NaN;
    s = String(s)
      .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
      .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
      .replace(/[,٬،\s]/g, '');
    return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  };
  const fmt = n => Number(n).toLocaleString('en-US');
  const txt = e => (e.textContent || '').trim();
  const norm = s => String(s || '').replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\u200c\u200b\u200e\u200f\s]+/g, '').trim();
  const visible = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const leaves = () => [...document.querySelectorAll('body *')].filter(e => e.children.length === 0 && visible(e));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // ---------- overlay (دو کارت: فروش / حذف) ----------
  let theme = 'dark';
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;bottom:16px;left:16px;z-index:2147483647;display:flex;flex-direction:column-reverse;gap:8px;max-width:400px;pointer-events:none';
  function makeBox() {
    const box = document.createElement('div');
    box.style.cssText = 'position:relative;display:none;pointer-events:auto;font:13px/1.8 "Segoe UI",Tahoma,sans-serif;direction:rtl;' +
      'padding:10px 14px 10px 34px;border-radius:12px;border-right:4px solid #1e5eff;backdrop-filter:blur(6px)';
    const msg = document.createElement('span');
    const x = document.createElement('span');
    x.textContent = '✕';
    x.style.cssText = 'position:absolute;left:11px;top:8px;cursor:pointer;opacity:.6;font-size:12px';
    x.onmouseenter = () => x.style.opacity = 1; x.onmouseleave = () => x.style.opacity = .6;
    x.onclick = () => { box.style.display = 'none'; };
    box.append(msg, x);
    return { box, msg };
  }
  const S = makeBox(), D = makeBox(), BY = makeBox();
  wrap.append(S.box, D.box, BY.box);
  document.documentElement.appendChild(wrap);

  function applyTheme(t) {
    theme = t === 'light' ? 'light' : 'dark';
    const dark = theme === 'dark';
    for (const B of [S, D, BY]) {
      B.box.style.background = dark ? 'rgba(15,23,42,.96)' : 'rgba(255,255,255,.97)';
      B.box.style.color = dark ? '#fff' : '#111827';
      B.box.style.boxShadow = dark ? '0 8px 28px rgba(0,0,0,.35)' : '0 8px 28px rgba(15,23,42,.18), 0 0 0 1px #e5e7eb';
    }
  }
  applyTheme('dark');
  try {
    chrome.storage.local.get('theme', r => applyTheme(r && r.theme));
    chrome.storage.onChanged.addListener(ch => { if (ch.theme) applyTheme(ch.theme.newValue); });
  } catch (e) {}

  function updateTitle() {
    if (cfg || dcfg || bState !== 'idle') { if (!document.title.startsWith('🤖')) document.title = '🤖 ' + document.title; }
    else document.title = document.title.replace(/^🤖 /, '');
  }
  function paint(B, icon, s, show) {
    if (!wrap.isConnected) document.documentElement.appendChild(wrap);
    B.msg.textContent = icon + ' ' + s;
    B.box.style.borderRightColor = s.startsWith('✅') ? '#16a34a' : s.startsWith('❌') ? '#dc2626' : s.startsWith('⚠️') ? '#d97706' : '#1e5eff';
    B.box.style.display = show ? 'block' : 'none';
    updateTitle();
  }
  const setStatus = s => { status = s; paint(S, '🤖', s, !!(cfg || fired)); };
  const setDStatus = s => { dStatus = s; paint(D, '🗑️', s, !!(dcfg || dfired)); };
  const setBStatus = s => { bStatus = s; paint(BY, '🛒', s, bShow); };

  // ---------- ردیف اول صف در #stockqueueBody ----------
  // ستون‌ها (راست به چپ): تعداد خرید، حجم خرید، قیمت خرید، قیمت فروش، حجم فروش، تعداد فروش
  function firstRow() {
    const mr = mobRow(0);
    if (mr) return mr;
    const r = document.querySelector('#stockqueueBody tr');
    if (!r) return null;
    const c = [...r.children].map(td => toNum(txt(td)));
    if (c.length < 6) return null;
    const v = x => (isNaN(x) ? 0 : x);
    return { buyPrice: v(c[2]), buyVol: v(c[1]), sellPrice: v(c[3]), sellVol: v(c[4]) };
  }
  function findVolume(price) {
    const f = firstRow();
    if (!f) return null;
    if (f.buyPrice === price) return f.buyVol;
    if (f.sellPrice === price) return f.sellVol;
    return null;
  }
  function firstInfo() {
    const f = firstRow();
    if (!f) return 'ردیف اول صف پیدا نشد';
    return `ردیف اول: خرید ${fmt(f.buyPrice)} (حجم ${fmt(f.buyVol)}) | فروش ${fmt(f.sellPrice)} (حجم ${fmt(f.sellVol)})`;
  }

  // ---------- order form helpers ----------
  function inputNear(label) {
    const inputs = [...document.querySelectorAll('input')].filter(visible);
    let best = null, bestD = 1e9;
    for (const l of leaves()) {
      if (txt(l) !== label) continue;
      const lr = l.getBoundingClientRect();
      for (const inp of inputs) {
        const ir = inp.getBoundingClientRect();
        const dy = ir.top - lr.bottom;
        const dx = Math.abs((ir.left + ir.right) / 2 - (lr.left + lr.right) / 2);
        if (dy >= -5 && dy < 60 && dx < 150) {
          const d = dy + dx;
          if (d < bestD) { bestD = d; best = inp; }
        }
      }
    }
    return best;
  }

  function setValue(inp, v) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    inp.focus();
    setter.call(inp, String(v));
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
    inp.blur();
  }

  function holdings(qtyInput) {
    const ra = document.querySelector('.sendorder_lblRemainAsset');     // «تعداد دارایی» سایت
    if (ra) { const n0 = toNum(txt(ra)); if (!isNaN(n0) && n0 > 0) return n0; }
    for (const l of leaves()) {
      if (!(txt(l).includes('تعداد دارایی') || (isMob() && txt(l).length < 30 && txt(l).includes('دارایی')))) continue;
      let c = l;
      for (let i = 0; i < 3 && c.parentElement; i++) {
        c = c.parentElement;
        for (const e of c.querySelectorAll('*')) {
          if (e.children.length === 0) { const n = toNum(txt(e)); if (!isNaN(n) && n > 0) return n; }
        }
      }
    }
    const n = toNum(qtyInput && qtyInput.value);
    return isNaN(n) ? null : n;
  }

  const getBtn = () => document.getElementById('send_order_btnSendOrder');

  function formInputs(btn) {
    const ok = i => !['checkbox', 'radio', 'hidden', 'button', 'submit'].includes(i.type);
    const attr = i => `${i.id} ${i.name} ${i.placeholder} ${i.className}`;
    const isPrice = i => /price|rate|قیمت/i.test(attr(i));
    const isQty = i => /count|quantity|qty|volume|amount|تعداد|حجم/i.test(attr(i));
    let ins = [...document.querySelectorAll('input[id^="send_order_"]')].filter(ok);
    if (ins.length < 2 && btn) {
      let c = btn;
      while (c.parentElement) {
        c = c.parentElement;
        const x = [...c.querySelectorAll('input')].filter(i => ok(i) && visible(i));
        if (x.length >= 2) { ins = x; break; }
      }
    }
    let price = ins.find(isPrice);
    let qty = ins.find(i => isQty(i) && i !== price);
    price = price || inputNear('قیمت');
    qty = qty || inputNear('تعداد');
    const ids = ins.map(i => i.id || i.name || i.className || i.type).join(', ');
    return { price, qty, ids };
  }

  // کلیک شبیه کلیک واقعی کاربر: با مختصات و روی المانی که واقعاً بالای آن نقطه است
  function realClick(el) {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    let t = el;
    if (r.width > 0 && r.height > 0) {
      const top = document.elementFromPoint(x, y);
      if (top && (el.contains(top) || top.contains(el))) t = top;
    }
    const base = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0, buttons: 1, detail: 1 };
    const fire = (type, Cls) => t.dispatchEvent(new Cls(type, base));
    fire('pointerdown', PointerEvent); fire('mousedown', MouseEvent);
    fire('pointerup', PointerEvent);   fire('mouseup', MouseEvent);
    fire('click', MouseEvent);
  }

  async function confirmDialog(maxWait = 400) {
    const t0 = Date.now();
    do {
      const okb = [...document.querySelectorAll('button,[role=button],a,div,span')]
        .filter(e => visible(e) && e.children.length <= 1)
        .find(b => ['تایید', 'تأیید', 'بله', 'ارسال'].includes(txt(b)));
      if (okb) { realClick(okb); return true; }
      if (maxWait <= 0) break;
      await sleep(40);
    } while (Date.now() - t0 < maxWait);
    return false;
  }

  // ======================= موبایل‌ویو (mobile.pishrobroker.ir) =======================
  // در حالت دسکتاپ هیچ‌کدام از این شاخه‌ها فعال نمی‌شود.
  function isMob() {
    return !!(document.getElementById('btn-buy') || document.getElementById('btn-sell') ||
      document.getElementById('current-clock') || document.getElementById('stock-details-container') ||
      document.getElementById('stockqueue_0_BestBuyLimitPrice') || /^mobile\./.test(location.hostname));
  }
  const ownText = el => [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('');

  // حجم‌های خلاصه‌ی موبایل: «515.5 M» ، «3.1 B» ، «12 K»
  function parseAbbr(s) {
    const m = normDigits(String(s)).replace(/[,٬]/g, '').trim().match(/^([\d.]+)\s*([KkMmBbTt]?)/);
    if (!m) return NaN;
    const mult = { '': 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[m[2].toUpperCase()];
    return Math.round(parseFloat(m[1]) * mult);
  }

  // ردیف i از صف: stockqueue_i_BestBuyLimitPrice / BestSellLimitPrice  (.pr = قیمت ، .qu = حجم)
  function mobRow(i) {
    const bp = document.getElementById(`stockqueue_${i}_BestBuyLimitPrice`);
    const sp = document.getElementById(`stockqueue_${i}_BestSellLimitPrice`);
    if (!bp && !sp) return null;
    const rd = td => {
      if (!td) return { price: 0, vol: 0 };
      const pr = td.querySelector('.pr'), qu = td.querySelector('.qu');
      const price = pr ? toNum(ownText(pr)) : NaN, vol = qu ? parseAbbr(txt(qu)) : NaN;
      return { price: isNaN(price) ? 0 : price, vol: isNaN(vol) ? 0 : vol };
    };
    const b = rd(bp), s2 = rd(sp);
    return { buyPrice: b.price, buyVol: b.vol, sellPrice: s2.price, sellVol: s2.vol };
  }

  // مقدارهای عددیِ کنار یک برچسب (.l → .v) ، مثل «بازه مجاز» یا «آستانه حجم»
  function labelValues(label) {
    const lab = [...document.querySelectorAll('.l')].find(e => norm(txt(e)) === norm(label));
    if (!lab || !lab.parentElement) return [];
    const v = lab.parentElement.querySelector('.v');
    if (!v) return [];
    let nums = [...v.querySelectorAll('span')].map(e => toNum(txt(e))).filter(n => !isNaN(n) && n > 0);
    if (!nums.length) { const n = toNum(txt(v)); if (!isNaN(n) && n > 0) nums = [n]; }
    return nums;
  }
  function mobMaxPrice() { const a = labelValues('بازه مجاز'); return a.length ? Math.max(...a) : null; }

  const mobSendBtn = word => [...document.querySelectorAll('#sendorder-container .send, .send')]
    .find(e => visible(e) && txt(e).includes(word));

  // نوع کادر از روی متن برچسب نزدیک آن: «قیمت» یا «تعداد»
  function labelKind(inp) {
    let c = inp;
    for (let i = 0; i < 4 && c.parentElement; i++) {
      c = c.parentElement;
      const t = txt(c), hasP = /قیمت/.test(t), hasQ = /تعداد|حجم/.test(t);
      if (hasP !== hasQ) return hasP ? 'price' : 'qty';
      if (hasP && hasQ) break;
    }
    return null;
  }

  function mobForm(btn) {
    const ok = i => !['checkbox', 'radio', 'hidden', 'button', 'submit'].includes(i.type) && visible(i);
    const root = document.getElementById('sendorder-container') || document;
    let ins = [...root.querySelectorAll('input')].filter(ok);
    if (ins.length < 2 && btn) {
      let c = btn;
      while (c.parentElement && ins.length < 2) { c = c.parentElement; ins = [...c.querySelectorAll('input')].filter(ok); }
    }
    const attr = i => `${i.id} ${i.name} ${i.placeholder} ${i.className}`;
    let price = ins.find(i => /price|قیمت/i.test(attr(i)));
    let qty = ins.find(i => /count|quantity|qty|volume|تعداد|حجم/i.test(attr(i)) && i !== price);
    for (const i of ins) {
      if (i === price || i === qty) continue;
      const k = labelKind(i);
      if (k === 'price' && !price) price = i; else if (k === 'qty' && !qty) qty = i;
    }
    price = price || inputNear('قیمت');
    qty = qty || inputNear('تعداد');
    return { price, qty, ids: ins.map(i => i.id || i.name || i.placeholder || i.type).join(', ') };
  }

  // فرم ارسال را برای «فروش» یا «خرید» آماده می‌کند و دکمه ارسال و کادرها را برمی‌گرداند
  async function prepareForm(kind) {
    const word = kind === 'sell' ? 'فروش' : 'خرید';
    if (isMob()) {
      let btn = mobSendBtn(word);
      if (!btn) {                                   // فرم بسته است ← با دکمه‌ی خرید/فروش پایین صفحه باز می‌شود
        const opener = document.getElementById(kind === 'sell' ? 'btn-sell' : 'btn-buy');
        if (!opener) return { err: `دکمه ${word} صفحه پیدا نشد (صفحه‌ی سهم را باز کنید)` };
        realClick(opener);
        for (let i = 0; i < 40 && !btn; i++) { await sleep(60); btn = mobSendBtn(word); }
        if (!btn) return { err: `فرم ارسال ${word} باز نشد` };
        await sleep(80);
      }
      const f = mobForm(btn);
      if (!f.price || !f.qty)
        return { err: `فیلد ${!f.price ? 'قیمت ' : ''}${!f.qty ? 'تعداد ' : ''}پیدا نشد. inputها: [${f.ids}]` };
      return { btn, price: f.price, qty: f.qty };
    }
    // ---- دسکتاپ: دقیقاً مثل قبل ----
    let btn = getBtn();
    if (!btn) return { err: 'دکمه #send_order_btnSendOrder پیدا نشد' };
    if (txt(btn) !== word) {
      const br = btn.getBoundingClientRect();
      const tab = leaves().filter(e => txt(e) === word && !btn.contains(e) && e.getBoundingClientRect().top < br.top)
                          .sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0];
      if (tab) { realClick(tab); await sleep(250); }
      btn = getBtn();
      if (!btn || txt(btn) !== word) return { err: `فرم روی حالت ${word} نرفت (تب ${word} را دستی بزنید)` };
    }
    const f = formInputs(btn);
    if (!f.price || !f.qty)
      return { err: `فیلد ${!f.price ? 'قیمت ' : ''}${!f.qty ? 'تعداد ' : ''}پیدا نشد. inputها: [${f.ids}]` };
    return { btn, price: f.price, qty: f.qty };
  }

  // سفارش‌های باز موبایل: هر ردیف = بالاترین والدی که فقط یک آیکون سطل (.tp-trash-v2) دارد
  function mobOrders(sym) {
    const s = norm(sym), out = [];
    const se = document.getElementById('stock_symbol');
    const stockSym = se ? norm(txt(se)) : '';
    for (const t of document.querySelectorAll('.tp-trash-v2')) {
      let name = '', pe = null, r = t.parentElement;
      while (r && r !== document.body && r.querySelectorAll('.tp-trash-v2').length <= 1) {
        if (!name) { const sy = r.querySelector('.symbol'); if (sy && txt(sy)) name = norm(txt(sy)); }
        if (!name) { const lb = r.querySelector('.order-more .lbl'); if (lb && txt(lb)) name = norm(txt(lb)); }
        if (!pe) pe = r.querySelector('[id="order-place"]');
        r = r.parentElement;
      }
      if (!name) name = stockSym;                    // تب «سفارشات باز» داخل صفحه‌ی همین سهم
      if (name !== s) continue;
      out.push({ pos: pe ? toNum(txt(pe)) : NaN, del: t });
    }
    return out;
  }

  // ======================= فروش شرطی =======================
  // پیام خطای «مانده/موجودی کافی نیست»
  const ERR_RE = /(مانده|موجودی)[\s\S]{0,40}کافی|کافی[\s\S]{0,20}نیست/;
  const errEls = () => [...document.querySelectorAll('body *')]
    .filter(e => e.children.length <= 1 && visible(e) && txt(e).length < 200 && ERR_RE.test(txt(e)));

  // آستانه حجم سایت: #stock_MaxQOrder (حداکثر تعداد در هر سفارش)
  function maxOrderQty() {
    if (isMob()) {
      const a = labelValues('آستانه حجم');
      if (a.length) return Math.max(...a);
      const f = document.querySelector('#sendorder-container .open-send-order');
      const n0 = f ? toNum(txt(f)) : NaN;
      return !isNaN(n0) && n0 > 0 ? n0 : 0;
    }
    const el = document.getElementById('stock_MaxQOrder');
    const n = el ? toNum(txt(el)) : NaN;
    return !isNaN(n) && n > 0 ? n : 0;
  }

  async function sell(price, wantedQty, autoConfirm, onProgress) {
    const p0 = await prepareForm('sell');
    if (p0.err) return { ok: false, msg: p0.err };

    const total = wantedQty || holdings(p0.qty);
    if (!total) return { ok: false, msg: 'تعداد پیدا نشد (در پاپ‌آپ تعداد را وارد کنید)' };

    const maxEl = isMob() ? null : document.getElementById('stock_MaxQOrder');
    const chunk = maxOrderQty() || total;
    const orders = Math.ceil(total / chunk);
    if (orders > 300) return { ok: false, msg: `تعداد سفارش‌ها (${fmt(orders)}) بیش از حد است؛ آستانه حجم ${fmt(chunk)}` };

    const baseline = new Set(errEls());
    let remaining = total, sentQty = 0, count = 0, quick = false, stop = '', insufficient = false;

    while (remaining > 0) {
      const p = await prepareForm('sell');
      if (p.err) { stop = p.err; break; }
      const q = Math.min(chunk, remaining);

      setValue(p.price, price);
      setValue(p.qty, q);
      // اگر مقدار ثبت نشد، برای سفارش کامل از خود سایت (کلیک روی آستانه حجم) استفاده کن
      if (toNum(p.qty.value) !== q && q === chunk && maxEl) { realClick(maxEl); await sleep(30); }

      realClick(p.btn);
      if (autoConfirm) {
        const got = await confirmDialog(quick ? 0 : 400);
        if (!got && count === 0) quick = true;      // سایت پنجره تأیید ندارد؛ دیگر منتظر نمی‌مانیم
      }
      await sleep(70);

      const err = errEls().find(e => !baseline.has(e));
      if (err) { insufficient = true; stop = txt(err); break; }   // این سفارش رد شد؛ حساب نمی‌شود

      count++; sentQty += q; remaining -= q;
      if (onProgress) onProgress(`در حال ارسال سفارش‌ها: ${count}/${orders} — ${fmt(sentQty)} از ${fmt(total)} سهم`);
    }

    if (sentQty === 0) return { ok: false, msg: stop ? `هیچ سفارشی ارسال نشد: ${stop}` : 'سفارشی ارسال نشد' };
    const base = `${fmt(sentQty)} از ${fmt(total)} سهم در ${count} سفارش با قیمت ${fmt(price)} ارسال شد`;
    if (remaining <= 0) return { ok: true, msg: `سفارش فروش ${base}` };
    if (insufficient) return { ok: true, msg: `${base}؛ سپس خطای «${stop}» (مانده کافی نبود)` };
    return { ok: true, partial: true, msg: `${base}؛ ${stop}` };
  }

  async function tickSell() {
    if (!cfg || fired) return;
    const v = findVolume(cfg.price);
    const now = Date.now();
    let trigger = false;
    if (v == null) {
      if (!lastSeen) { setStatus('قیمت ' + cfg.price + ' در ردیف اول صف نیست'); return; }
      if (now - lastSeen > 600) trigger = true;           // ردیف کامل خالی شد
      else return;
    } else {
      lastSeen = now;
      setStatus(`در حال پایش — حجم فعلی: ${fmt(v)} | هدف: ${fmt(cfg.volume)}`);
      if (v <= cfg.volume) trigger = true;
    }
    if (!trigger) return;
    fired = true;
    releaseTicker();
    const c = cfg;
    const r = await sell(c.price, c.qty, c.autoConfirm, setStatus);
    if (r.ok) { cfg = null; setStatus((r.partial ? '⚠️ ' : '✅ ') + r.msg); return; }
    c.tries = (c.tries || 0) + 1;
    if (c.tries >= 5) { cfg = null; setStatus('❌ ' + r.msg); return; }
    setStatus(`⚠️ ${r.msg} — تلاش مجدد (${c.tries}/5)`);
    await sleep(1000);
    if (cfg === c) { fired = false; ensureTicker(); }
  }

  // ======================= حذف سفارش =======================
  // حجم کل صف: #stockqueue_0_BestBuyLimitQuantity  (در صورت نبود: حجم خرید ردیف اول)
  function totalQueueVol() {
    const el = document.querySelector('#stockqueue_0_BestBuyLimitQuantity');
    if (el) { const n = toNum(txt(el)); if (!isNaN(n)) return n; }
    const f = firstRow();
    return f ? f.buyVol : null;
  }

  // سفارش‌های باز با نام نماد: #cell_symbol ، جایگاه حجمی: #cell_OrderVolume ، حذف: #cell_OrderDelete
  function orderRows(sym) {
    if (isMob()) return mobOrders(sym);
    const s = norm(sym), out = [];
    for (const c of document.querySelectorAll('#cell_symbol')) {
      if (norm(txt(c)) !== s) continue;
      let r = c.parentElement;
      while (r && !(r.querySelector('#cell_OrderDelete') && r.querySelectorAll('#cell_symbol').length <= 1)) r = r.parentElement;
      if (!r) continue;
      const pv = r.querySelector('#cell_OrderVolume');
      out.push({
        pos: pv ? toNum(txt(pv)) : NaN,
        del: r.querySelector('#cell_OrderDelete .tp-delete') || r.querySelector('#cell_OrderDelete')
      });
    }
    return out;
  }

  // روش‌های کلیک روی آیکون حذف: ۱) کلیک با مختصات  ۲) click() روی li  ۳) click() روی آیکون
  function clickDelete(del, attempt) {
    const li = del.closest('#cell_OrderDelete') || del;
    if (attempt === 0) realClick(del);
    else if (attempt === 1) li.click();
    else del.click();
  }

  // حذف دسته‌ای و همزمان: روی دکمه حذف همه‌ی سفارش‌های این نماد پشت‌سرهم و بدون انتظار کلیک می‌شود،
  // همزمان پنجره‌های تأیید هم زده می‌شوند. اگر سایت همزمان را نپذیرفت، یکی‌یکی ادامه می‌دهد.
  async function deleteAll(c, onProgress) {
    const initial = orderRows(c.symbol).length;
    if (!initial) return { ok: false, msg: 'سفارشی برای این نماد در لیست پیدا نشد' };
    const count = () => orderRows(c.symbol).length;
    const prog = () => onProgress && onProgress(`در حال حذف «${c.symbol}»: ${initial - count()} از ${initial} سفارش حذف شد`);
    let stop = '';

    // مرحله ۱: همه یک‌جا (تا ۳ دور با روش‌های مختلف کلیک)
    for (let pass = 0; pass < 3 && count() > 0; pass++) {
      const rows = orderRows(c.symbol);
      const dels = rows.map(r => r.del).filter(Boolean);
      if (!dels.length) { stop = 'دکمه حذف (#cell_OrderDelete) پیدا نشد'; break; }
      const before = rows.length;

      for (const d of dels) clickDelete(d, pass);          // همه بدون هیچ انتظاری

      const t0 = Date.now();
      while (Date.now() - t0 < 2500) {                       // تأیید پنجره‌ها هم‌زمان با حذف‌شدن‌ها
        if (c.autoConfirm) await confirmDialog(0);
        prog();
        if (count() === 0) break;
        await sleep(40);
      }
      const removed = before - count();
      if (count() > 0 && removed <= 1 && before > 1) break;  // سایت کلیک همزمان را نپذیرفت
    }

    // مرحله ۲ (پشتیبان): هرچه مانده یکی‌یکی
    if (count() > 0) {
      let fails = 0, attempt = 0, guard = 0;
      while (count() > 0 && guard++ < 500) {
        const rows = orderRows(c.symbol);
        const row = rows[0];
        if (!row.del) { stop = 'دکمه حذف (#cell_OrderDelete) پیدا نشد'; break; }
        const before = rows.length;
        clickDelete(row.del, attempt);
        if (c.autoConfirm) await confirmDialog(400);
        let gone = false;
        for (let i = 0; i < 30; i++) {
          await sleep(100);
          if (count() < before) { gone = true; break; }
        }
        if (gone) { fails = 0; attempt = 0; prog(); }
        else {
          fails++; attempt = (attempt + 1) % 3;
          if (fails >= 3) { stop = 'سفارش با کلیک حذف نشد (شاید پنجره تأیید باز مانده)'; break; }
        }
      }
    }

    const left = count(), deleted = initial - left;
    if (deleted <= 0) return { ok: false, msg: stop || 'هیچ سفارشی حذف نشد' };
    if (left === 0) return { ok: true, msg: `همه‌ی ${deleted} سفارش «${c.symbol}» حذف شد` };
    return { ok: true, partial: true, msg: `${deleted} از ${initial} سفارش «${c.symbol}» حذف شد؛ ${left} سفارش باقی ماند (${stop || 'نامشخص'})` };
  }

  // شرط دو مرحله‌ای: ۱) حجم کل صف به عدد برسد  ←  ۲) سپس جایگاه حجمی به عدد برسد
  async function tickDel() {
    if (!dcfg || dfired) return;
    const total = totalQueueVol();
    const rows = orderRows(dcfg.symbol);
    const now = Date.now();
    if (!rows.length) {
      if (dSeen && now - dLast > 1500) {
        dcfg = null; releaseTicker();
        setDStatus('⚠️ سفارش این نماد دیگر در لیست نیست؛ پایش متوقف شد');
      } else if (!dSeen) setDStatus(`سفارش بازی برای نماد «${dcfg.symbol}» پیدا نشد`);
      return;
    }
    dSeen = true; dLast = now;
    if (!dcfg.stage1 && total != null && total <= dcfg.total) dcfg.stage1 = true;   // قفل می‌شود
    const pos = rows.map(r => r.pos).filter(p => !isNaN(p));
    const curPos = pos.length ? fmt(Math.min(...pos)) : '؟';
    setDStatus(dcfg.stage1
      ? `مرحله ۱ ✅ (کل صف رسید) — مرحله ۲: جایگاه ${curPos} | هدف ≤ ${fmt(dcfg.pos)}`
      : `مرحله ۱: کل صف ${total == null ? '؟' : fmt(total)} | هدف ≤ ${fmt(dcfg.total)} (جایگاه فعلی ${curPos})`);
    if (!dcfg.stage1) return;
    if (!rows.some(r => !isNaN(r.pos) && r.pos <= dcfg.pos)) return;

    dfired = true; releaseTicker();
    const c = dcfg;
    const r = await deleteAll(c, setDStatus);
    if (r.ok) { dcfg = null; setDStatus((r.partial ? '⚠️ ' : '✅ ') + r.msg); return; }
    c.tries = (c.tries || 0) + 1;
    if (c.tries >= 3) { dcfg = null; setDStatus('❌ ' + r.msg); return; }
    setDStatus(`⚠️ ${r.msg} — تلاش با روش دیگر (${c.tries}/3)`);
    await sleep(500);
    if (dcfg === c) { dfired = false; ensureTicker(); }
  }

  // ======================= خرید سرخط (اتوکلیکر) =======================
  const ERR_BUY = /(اعتبار|قدرت|موجودی|مانده)[\s\S]{0,40}کافی|کافی[\s\S]{0,20}نیست/;
  const buyErrs = () => [...document.querySelectorAll('body *')]
    .filter(e => e.children.length <= 1 && visible(e) && txt(e).length < 200 && ERR_BUY.test(txt(e)));

  const normDigits = x => String(x)
    .replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));

  // ساعت سایت: <clock class="clock">12:42:18</clock>
  function siteClock() {
    const el = document.getElementById('current-clock') || document.querySelector('clock.clock') || document.querySelector('clock');
    if (!el) return null;
    const m = normDigits(txt(el)).match(/(\d{1,2}):(\d{2}):(\d{2})/);
    if (!m) return null;
    return { sec: +m[1] * 3600 + +m[2] * 60 + +m[3], text: `${m[1].padStart(2, '0')}:${m[2]}:${m[3]}` };
  }
  function parseTime(str) {
    const m = normDigits(str).trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!m) return null;
    const h = +m[1], mi = +m[2], se = +(m[3] || 0);
    if (h > 23 || mi > 59 || se > 59) return null;
    return { sec: h * 3600 + mi * 60 + se, text: `${String(h).padStart(2, '0')}:${m[2]}:${String(se).padStart(2, '0')}` };
  }

  // تایمر مستقل از تب فعال (Worker؛ در صورت نشدن setInterval)
  function makeTicker(ms, fn) {
    let w = null, t = null;
    const fb = () => { if (!t) t = setInterval(fn, ms); };
    try {
      const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(1),${ms})`], { type: 'text/javascript' }));
      w = new Worker(url);
      w.onmessage = () => fn();
      w.onerror = () => { try { w.terminate(); } catch (e) {} w = null; fb(); };
    } catch (e) { w = null; fb(); }
    return { stop() { if (w) { try { w.terminate(); } catch (e) {} w = null; } clearInterval(t); t = null; } };
  }

  function bHalt() {
    if (bTickR) { bTickR.stop(); bTickR = null; }
    if (bWaitR) { bWaitR.stop(); bWaitR = null; }
    bState = 'idle';
  }
  function bStop(msg) { bHalt(); bcfg = null; setBStatus(msg || 'متوقف شد'); }

  function startClicking() {
    if (bWaitR) { bWaitR.stop(); bWaitR = null; }
    bState = 'running'; bClicks = 0; bBusy = false;
    bBaseline = new Set(buyErrs());
    bTickR = makeTicker(bcfg.ms, buyTick);
    setBStatus('شروع شد...');
  }

  // یک بار کلیک: قیمت و حجم را (اگر عوض شده بود) می‌گذارد و دکمه خرید را می‌زند
  async function buyTick() {
    if (bState !== 'running' || bBusy || !bcfg) return;
    bBusy = true;
    const c = bcfg;
    try {
      const err = buyErrs().find(e => !bBaseline.has(e));
      if (err) { bStop(`⚠️ متوقف شد — ${bClicks} کلیک انجام شد؛ خطا: ${txt(err)}`); return; }

      const p = await prepareForm('buy');
      if (p.err) { bStop('❌ ' + p.err); return; }
      if (bState !== 'running') return;
      if (toNum(p.price.value) !== c.price) setValue(p.price, c.price);
      if (toNum(p.qty.value) !== c.qty) setValue(p.qty, c.qty);

      realClick(p.btn);
      bClicks++;
      await confirmDialog(0);
      if (bState !== 'running') return;      // در این فاصله توقف زده شده
      setBStatus(`در حال کلیک — ${fmt(bClicks)} کلیک | هر ${c.ms}ms | قیمت ${fmt(c.price)} × ${fmt(c.qty)}`);
    } finally { bBusy = false; }
  }

  // انتظار تا رسیدن ساعت سایت به زمان مورد نظر (هر ۲۰ms چک می‌شود)
  function waitTick() {
    if (bState !== 'waiting' || !bcfg) return;
    const c = siteClock();
    if (!c) { if (bLastSec !== -2) { bLastSec = -2; setBStatus('⚠️ ساعت سایت پیدا نشد'); } return; }
    if (c.sec >= bcfg.at) { startClicking(); return; }
    if (c.sec !== bLastSec) {
      bLastSec = c.sec;
      setBStatus(`منتظر ساعت ${bcfg.atText} — ساعت سایت ${c.text} (${bcfg.at - c.sec} ثانیه مانده)`);
    }
  }

  // ---------- ticker مشترک: مستقل از تب فعال (Worker + MutationObserver) ----------
  let worker = null, mo = null, timer = null, lastRun = 0;
  function runAll() {
    const n = Date.now();
    if (n - lastRun < 15) return;
    lastRun = n;
    tickSell(); tickDel();
  }
  function ensureTicker() {
    if (worker || timer || mo) return;
    const fallback = () => { if (!timer) timer = setInterval(runAll, 100); };
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(()=>postMessage(1),100)'], { type: 'text/javascript' }));
      worker = new Worker(url);
      worker.onmessage = () => runAll();
      worker.onerror = () => { try { worker.terminate(); } catch (e) {} worker = null; fallback(); };
    } catch (e) { worker = null; fallback(); }
    mo = new MutationObserver(() => runAll());
    mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  }
  function stopTicker() {
    clearInterval(timer); timer = null;
    if (worker) { try { worker.terminate(); } catch (e) {} worker = null; }
    if (mo) { mo.disconnect(); mo = null; }
  }
  function releaseTicker() {
    if (!((cfg && !fired) || (dcfg && !dfired))) stopTicker();
  }

  // ---------- پیام‌ها ----------
  const relevant = () => !!(document.getElementById('send_order_btnSendOrder') || document.getElementById('stockqueueBody') || document.getElementById('btnSetMaxPrice') || document.getElementById('btn-buy') || document.getElementById('current-clock'));
  const relevantDel = () => !!document.querySelector('#cell_symbol, #cell_OrderDelete, #stockqueue_0_BestBuyLimitQuantity, #stockqueueBody, .tp-trash-v2, #cell_qunatity');

  function handle(m, reply) {
    if (m.type === 'pin') {
      if (window !== window.top) return false;
      openDrawer(); reply({ pinned: true }); return true;
    } else if (m.type === 'unpin') {
      if (window !== window.top) return false;
      closeDrawer(true); reply({ unpinned: true }); return true;
    } else if (m.type === 'info') {
      if (window !== window.top) return false;
      reply({ title: document.title.replace(/^🤖 /, '') }); return true;

    // ---------- فروش ----------
    } else if (m.type === 'start') {
      if (!relevant()) return false;
      const v0 = findVolume(m.price);
      if (v0 == null) {
        setStatus('❌ شروع نشد: قیمت وارد شده با قیمت ردیف اول صف یکی نیست. ' + firstInfo());
        S.box.style.display = 'block';
        reply({ status }); return true;
      }
      if (m.volume > v0) {
        setStatus(`❌ شروع نشد: حجم وارد شده (${fmt(m.volume)}) باید کمتر یا مساوی حجم فعلی ردیف اول (${fmt(v0)}) باشد`);
        S.box.style.display = 'block';
        reply({ status }); return true;
      }
      cfg = { volume: m.volume, price: m.price, qty: m.qty || 0, autoConfirm: true };
      fired = false; lastSeen = 0;
      ensureTicker();
      setStatus(`شروع شد — حجم فعلی ${fmt(v0)} | هدف ${fmt(m.volume)}`);
    } else if (m.type === 'stop') {
      if (!relevant()) return false;
      cfg = null; fired = false; releaseTicker(); setStatus('متوقف شد');
    } else if (m.type === 'test') {
      if (!relevant()) return false;
      const v = findVolume(m.price);
      const b = getBtn(); const { price: p, qty: q, ids } = formInputs(b);
      setStatus(`تست — ${firstInfo()} | حجم ردیف اول با قیمت ${m.price}: ${v == null ? 'ناهمخوان' : fmt(v)} | تعداد: ${m.qty || holdings(q) || '؟'} | آستانه حجم: ${maxOrderQty() ? fmt(maxOrderQty()) : 'پیدا نشد'} | تعداد سفارش‌ها: ${(m.qty || holdings(q)) && maxOrderQty() ? Math.ceil((m.qty || holdings(q)) / maxOrderQty()) : 1} | فیلد قیمت: ${p ? 'ok' : 'نه'} | فیلد تعداد: ${q ? 'ok' : 'نه'} | inputها: [${ids}]`);
      S.box.style.display = 'block';
    } else if (m.type === 'clear') {
      cfg = null; fired = false; lastSeen = 0; status = 'آماده';
      releaseTicker(); S.box.style.display = 'none'; updateTitle();
    } else if (m.type === 'status') {
      if (!relevant()) return false;

    // ---------- خرید سرخط ----------
    } else if (m.type === 'buy_start' || m.type === 'buy_now') {
      if (!relevant()) return false;
      bShow = true;
      const fail = t => { setBStatus('❌ شروع نشد: ' + t); BY.box.style.display = 'block'; reply({ status: bStatus }); return true; };
      if (!m.price || !m.qty) return fail('قیمت و حجم را وارد کنید');
      if (!m.ms || m.ms < 100) return fail('سرعت کلیکر حداقل ۱۰۰ میلی‌ثانیه است');
      bHalt();
      bcfg = { price: m.price, qty: m.qty, ms: m.ms, at: null, atText: '' };
      if (m.type === 'buy_start') {
        const t = parseTime(m.time || '');
        if (!t) { bcfg = null; return fail('زمان را مثل 08:45:00 وارد کنید (یا «شروع دستی» را بزنید)'); }
        const c = siteClock();
        if (c && t.sec < c.sec - 5) { bcfg = null; return fail(`زمان ${t.text} گذشته است (ساعت سایت ${c.text})`); }
        bcfg.at = t.sec; bcfg.atText = t.text;
        bState = 'waiting'; bLastSec = -1;
        bWaitR = makeTicker(20, waitTick);
        setBStatus(`در انتظار ساعت ${t.text}...`);
      } else {
        startClicking();
      }
      reply({ status: bStatus }); return true;
    } else if (m.type === 'buy_stop') {
      if (!relevant()) return false;
      bShow = true;
      bStop(bState === 'running' ? `متوقف شد — ${fmt(bClicks)} کلیک انجام شد` : 'متوقف شد');
      reply({ status: bStatus }); return true;
    } else if (m.type === 'buy_clear') {
      bHalt(); bcfg = null; bShow = false; bStatus = 'آماده';
      BY.box.style.display = 'none'; updateTitle();
      reply({ status: bStatus }); return true;
    } else if (m.type === 'buy_status') {
      if (!relevant()) return false;
      reply({ status: bStatus, active: bState !== 'idle' }); return true;

    } else if (m.type === 'any_active') {
      reply({ active: !!(cfg || dcfg || bState !== 'idle') }); return true;

    } else if (m.type === 'head') {
      // سرخط صف: قیمت و حجم ردیف اول (خرید؛ اگر خالی بود فروش) + حجم کل صف + تعداد دارایی
      if (!relevant()) return false;
      const f = firstRow();
      const useBuy = f && f.buyPrice > 0;
      const ra = document.querySelector('.sendorder_lblRemainAsset');
      const assets = ra ? toNum(txt(ra)) : (isMob() ? (holdings(null) || NaN) : NaN);
      reply({
        head: f ? { price: useBuy ? f.buyPrice : f.sellPrice, volume: useBuy ? f.buyVol : f.sellVol,
                    side: useBuy ? 'خرید' : 'فروش', total: totalQueueVol() } : null,
        assets: !isNaN(assets) && assets > 0 ? assets : null,
        maxPrice: isMob() ? mobMaxPrice() : (() => { const e = document.getElementById('btnSetMaxPrice'); const n = e ? toNum(txt(e)) : NaN; return isNaN(n) ? null : n; })(),
        maxQty: maxOrderQty() || null,
        clock: (siteClock() || {}).text || null
      });
      return true;

    // ---------- حذف سفارش ----------
    } else if (m.type === 'del_start') {
      if (!relevantDel()) return false;
      const rows = orderRows(m.symbol), total = totalQueueVol();
      const fail = t => { setDStatus('❌ شروع نشد: ' + t); D.box.style.display = 'block'; reply({ status: dStatus }); return true; };
      if (!rows.length) return fail(`سفارش بازی برای نماد «${m.symbol}» در لیست سفارشات باز پیدا نشد`);
      if (total == null) return fail('حجم کل صف پیدا نشد');
      const posNow = rows.map(r => r.pos).filter(p => !isNaN(p));
      const stage1 = total <= m.total;
      dcfg = { symbol: m.symbol, total: m.total, pos: m.pos, autoConfirm: true, stage1 };
      dfired = false; dSeen = false; dLast = 0;
      ensureTicker();
      setDStatus(`شروع شد — «${m.symbol}» | ابتدا کل صف ≤ ${fmt(m.total)}، سپس جایگاه ≤ ${fmt(m.pos)}` + (stage1 ? (posNow.some(p => p <= m.pos) ? ' — شرط همین الان برقرار است، حذف می‌شود' : ' (مرحله ۱ از قبل برقرار است)') : ''));
      reply({ status: dStatus }); return true;
    } else if (m.type === 'del_stop') {
      if (!relevantDel()) return false;
      dcfg = null; dfired = false; releaseTicker(); setDStatus('متوقف شد');
      reply({ status: dStatus }); return true;
    } else if (m.type === 'del_test') {
      if (!relevantDel()) return false;
      const rows = orderRows(m.symbol), total = totalQueueVol();
      setDStatus(`تست — کل صف: ${total == null ? 'پیدا نشد' : fmt(total)} | سفارش‌های «${m.symbol}»: ${rows.length}` +
        rows.map((r, i) => ` | #${i + 1} جایگاه ${isNaN(r.pos) ? '؟' : fmt(r.pos)} حذف:${r.del ? 'ok' : 'نه'}`).join(''));
      D.box.style.display = 'block';
      reply({ status: dStatus }); return true;
    } else if (m.type === 'del_clear') {
      dcfg = null; dfired = false; dSeen = false; dStatus = 'آماده';
      releaseTicker(); D.box.style.display = 'none'; updateTitle();
      reply({ status: dStatus }); return true;
    } else if (m.type === 'del_status') {
      if (!relevantDel()) return false;
      reply({ status: dStatus, active: !!dcfg }); return true;
    }
    reply({ status, active: !!cfg });
    return true;
  }
  chrome.runtime.onMessage.addListener((m, _s, reply) => handle(m, reply));

  // ======================= پنل پین‌شده (کشوی کنار صفحه) =======================
  let drawer = null, frame = null, drawerOpen = false, side = 'right', btns = [];
  const DW = () => Math.min(372, Math.floor(window.innerWidth * 0.92));
  try { chrome.storage.local.get('drawerSide', r => { if (r && r.drawerSide) side = r.drawerSide; }); } catch (e) {}

  // صفحه‌ی سایت را به اندازه‌ی پنل کنار می‌زند تا بخشی از سایت زیر پنل پنهان نماند
  function applyLayout() {
    const html = document.documentElement;
    html.style.removeProperty('margin-right');
    html.style.removeProperty('margin-left');
    const open = !!(drawer && drawerOpen);
    if (open) html.style.setProperty('margin-' + side, DW() + 'px', 'important');
    wrap.style.left = open && side === 'left' ? (DW() + 16) + 'px' : '16px';   // کارت‌های وضعیت زیر پنل نروند
    window.dispatchEvent(new Event('resize'));                                   // تا چیدمان سایت دوباره محاسبه شود
    setTimeout(() => window.dispatchEvent(new Event('resize')), 320);
  }

  function placeDrawer() {
    if (!drawer) return;
    const r = side === 'right';
    drawer.style.width = DW() + 'px';
    drawer.style.left = r ? 'auto' : '0';
    drawer.style.right = r ? '0' : 'auto';
    drawer.style.boxShadow = (r ? '-' : '') + '8px 0 28px rgba(0,0,0,.3)';
    drawer.style.transform = drawerOpen ? 'translateX(0)' : (r ? 'translateX(100%)' : 'translateX(-100%)');
    btns.forEach((b, i) => {
      b.style.left = r ? '-32px' : 'auto';
      b.style.right = r ? 'auto' : '-32px';
      b.style.borderRadius = r ? '10px 0 0 10px' : '0 10px 10px 0';
      b.style.top = `calc(36% + ${i * 58}px)`;
    });
  }

  function setDrawer(open) { drawerOpen = open; placeDrawer(); applyLayout(); }

  function closeDrawer(withToast) {
    if (drawer) drawer.remove();
    drawer = null; frame = null; drawerOpen = false; btns = [];
    applyLayout();
    if (!withToast) return;
    const t = document.createElement('div');
    t.textContent = '📌 پنل از حالت پین خارج شد؛ برای باز کردن، روی آیکون افزونه بزنید.';
    t.style.cssText = 'position:fixed;top:16px;right:16px;z-index:2147483647;background:rgba(15,23,42,.96);color:#fff;' +
      'font:13px/1.8 "Segoe UI",Tahoma,sans-serif;direction:rtl;padding:10px 14px;border-radius:12px;' +
      'box-shadow:0 8px 28px rgba(0,0,0,.35);transition:opacity .4s';
    document.documentElement.appendChild(t);
    setTimeout(() => { t.style.opacity = '0'; }, 3200);
    setTimeout(() => t.remove(), 3700);
  }

  function openDrawer() {
    if (drawer && drawer.isConnected) { setDrawer(true); return; }
    drawer = document.createElement('div');
    drawer.style.cssText = 'position:fixed;top:0;bottom:0;z-index:2147483646;transition:transform .28s ease;direction:ltr;background:transparent';
    frame = document.createElement('iframe');
    frame.src = chrome.runtime.getURL('popup.html?pinned=1');
    frame.style.cssText = 'width:100%;height:100%;border:0;display:block;background:transparent';

    const mk = (label, bg, title, fn) => {
      const b = document.createElement('div');
      b.textContent = label; b.title = title;
      b.style.cssText = `position:absolute;width:32px;height:52px;background:${bg};color:#fff;` +
        'display:flex;align-items:center;justify-content:center;cursor:pointer;' +
        'font:16px "Segoe UI",Tahoma,sans-serif;box-shadow:0 2px 10px rgba(0,0,0,.25);user-select:none';
      b.onclick = fn;
      return b;
    };
    btns = [
      mk('⚡', '#1e5eff', 'باز / بسته کردن پنل', () => setDrawer(!drawerOpen)),
      mk('⇄', '#0f766e', 'تغییر طرف پنل (راست / چپ)', () => {
        side = side === 'right' ? 'left' : 'right';
        try { chrome.storage.local.set({ drawerSide: side }); } catch (e) {}
        placeDrawer(); applyLayout();
      }),
      mk('✕', '#6b7280', 'بستن کامل پنل', () => closeDrawer(false))
    ];
    drawer.append(frame, ...btns);
    document.documentElement.appendChild(drawer);
    placeDrawer();                       // ابتدا بیرون از صفحه
    setTimeout(() => setDrawer(true), 30);
  }

  // پل ارتباطی پنل پین‌شده ↔ همین صفحه (فقط پیام‌های خودِ iframe پذیرفته می‌شود)
  if (window === window.top) {
    window.addEventListener('message', e => {
      if (!frame || e.source !== frame.contentWindow) return;
      const d = e.data;
      if (!d || !d.__pishro || !d.msg || d.msg.type === 'pin') return;
      let origin = '*';
      try { origin = new URL(frame.src).origin; if (origin === 'null') origin = '*'; } catch (_) {}
      let replied = false;
      const reply = r => {
        if (replied || !frame) return;
        replied = true;
        frame.contentWindow.postMessage({ __pishroReply: 1, id: d.id, reply: r || null }, origin);
      };
      const keep = handle(d.msg, reply);
      if (!keep && !replied) reply(null);
    });
  }
})();
