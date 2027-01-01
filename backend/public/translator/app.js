/* The mobile app opens app.html in a hidden WebView: its own JavaScript engine cannot run WebAssembly. */
(function () {
  var send = function (data) { window.ReactNativeWebView.postMessage(JSON.stringify(data)); };
  var worker = new Worker('worker.js');
  worker.onmessage = function (e) { send(e.data); };
  worker.onerror = function (e) { send({ failed: e.message || 'worker' }); };
  var base = new URL('.', location.href).href;
  window.translate = function (id, lang, texts) { worker.postMessage({ id: id, base: base, lang: lang, texts: texts }); };
  // It needs about 300 MB: not on phones with less than 4 GB (Safari does not say how much there is)
  var small = navigator.deviceMemory < 4;
  send({ ready: !small && typeof DecompressionStream !== 'undefined' && typeof WebAssembly !== 'undefined' });
})();
