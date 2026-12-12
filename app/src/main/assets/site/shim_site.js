// جایگزین chrome.* برای اجرای content.js داخل WebView (بدون دست‌زدن به window.chrome خود سایت)
(function () {
  if (window.__pishroChrome) return;
  var listeners = [], themeListeners = [], theme = 'dark';

  window.__pishroChrome = {
    runtime: { onMessage: { addListener: function (f) { listeners.push(f); } }, getURL: function (p) { return p; } },
    storage: {
      local: {
        get: function (k, cb) { var r = {}; if (k === 'theme') r.theme = theme; if (cb) cb(r); },
        set: function () {}
      },
      onChanged: { addListener: function (f) { themeListeners.push(f); } }
    }
  };

  function post(o) { try { PishroNative.post(JSON.stringify(o)); } catch (e) {} }

  // id: شناسه‌ی درخواست؛ پاسخ با همان id به پنل برمی‌گردد
  window.__pishroHandle = function (id, msg) {
    if (!msg) { post({ id: id, reply: null }); return; }
    if (msg.type === '__theme') {
      theme = msg.theme;
      themeListeners.forEach(function (f) { try { f({ theme: { newValue: theme } }); } catch (e) {} });
      post({ id: id, reply: { ok: true } });
      return;
    }
    if (msg.type === 'pin' || msg.type === 'unpin') { post({ id: id, reply: null }); return; }  // کشوی کنار صفحه در اپ لازم نیست
    var responded = false, keep = false;
    var reply = function (r) { if (responded) return; responded = true; post({ id: id, reply: r === undefined ? null : r }); };
    listeners.forEach(function (f) { try { if (f(msg, {}, reply) === true) keep = true; } catch (e) {} });
    if (!responded && !keep) post({ id: id, reply: null });
  };
})();
