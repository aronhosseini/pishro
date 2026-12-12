// جایگزین chrome.* برای پنل: ذخیره‌سازی = localStorage ، ارتباط با سایت = پل بومی اندروید
(function () {
  var pend = {}, seq = 1;

  window.__pishroReply = function (id, json) {
    var f = pend[id];
    if (!f) return;
    delete pend[id];
    var v;
    try { v = (json === 'null' || json === null) ? undefined : JSON.parse(json); } catch (e) { v = undefined; }
    f(v);
  };

  function keysOf(k) {
    if (k == null) return Object.keys(localStorage).filter(function (x) { return x.indexOf('p_') === 0; }).map(function (x) { return x.slice(2); });
    return Array.isArray(k) ? k : [k];
  }

  var storage = {
    get: function (k) {
      var out = {};
      keysOf(k).forEach(function (key) {
        var v = localStorage.getItem('p_' + key);
        if (v !== null) { try { out[key] = JSON.parse(v); } catch (e) {} }
      });
      return Promise.resolve(out);
    },
    set: function (obj) {
      Object.keys(obj).forEach(function (k) { localStorage.setItem('p_' + k, JSON.stringify(obj[k])); });
      if ('theme' in obj) Android.send(0, JSON.stringify({ type: '__theme', theme: obj.theme }));
      return Promise.resolve();
    },
    remove: function (k) { keysOf(k).forEach(function (key) { localStorage.removeItem('p_' + key); }); return Promise.resolve(); },
    clear: function () { keysOf(null).forEach(function (key) { localStorage.removeItem('p_' + key); }); return Promise.resolve(); }
  };

  window.chrome = {
    storage: { local: storage },
    runtime: { getURL: function (p) { return p; } },
    scripting: { executeScript: function () { return Promise.resolve([]); } },   // تزریق در سمت بومی انجام می‌شود
    tabs: {
      query: function () { return Promise.resolve([{ id: 1, title: Android.getTitle() }]); },
      sendMessage: function (tabId, msg) {
        return new Promise(function (resolve) {
          var id = seq++;
          pend[id] = resolve;
          Android.send(id, JSON.stringify(msg));
          setTimeout(function () { if (pend[id]) { delete pend[id]; resolve(undefined); } }, 4000);
        });
      }
    }
  };
})();
