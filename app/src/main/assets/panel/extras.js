// روی موبایل دابل‌کلیک سخت است؛ کنار هر کادر قابل‌پر‌شدن یک دکمه‌ی ⤓ می‌گذاریم (همان اثر دابل‌کلیک)
(function () {
  ['vol', 'price', 'qty', 'dtotal', 'bprice', 'bqty', 'btime'].forEach(function (id) {
    var el = document.getElementById(id);
    if (!el || !el.parentElement) return;
    var hasUnit = !!el.parentElement.querySelector('.unit');
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = '⤓';
    b.title = 'پر کردن از صفحه';
    b.style.cssText = 'position:absolute;top:50%;transform:translateY(-50%);left:' + (hasUnit ? '54px' : '8px') +
      ';width:32px;height:30px;padding:0;border-radius:8px;background:var(--brand);color:#fff;font-size:15px;border:0';
    b.onclick = function () { el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); };
    el.parentElement.appendChild(b);
  });

  // هم‌گام کردن تم پنل با کارت‌های وضعیت روی سایت
  setTimeout(function () {
    var t = document.documentElement.getAttribute('data-theme');
    if (t) Android.send(0, JSON.stringify({ type: '__theme', theme: t }));
  }, 900);
})();
