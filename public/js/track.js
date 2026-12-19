// Balise de suivi des visites Webify : envoie une page vue à /api/track.
// Pas de cookie : un identifiant anonyme aléatoire est gardé dans le navigateur.
(function () {
  try {
    if (navigator.webdriver) return;
    var rand = function () { return Math.random().toString(36).slice(2) + Date.now().toString(36); };
    var store = function (s, k) { try { var v = s.getItem(k); if (!v) { v = rand(); s.setItem(k, v); } return v; } catch (e) { return null; } };
    var params = new URLSearchParams(location.search);
    var payload = {
      path: location.pathname,
      referrer: document.referrer || '',
      utm_source: params.get('utm_source') || (params.get('fbclid') ? 'facebook' : params.get('gclid') ? 'google-ads' : ''),
      visitor_id: store(localStorage, 'wf_vid'),
      session_id: store(sessionStorage, 'wf_sid'),
      device: /Mobi|Android|iPhone/i.test(navigator.userAgent) ? 'mobile' : 'desktop'
    };
    var body = JSON.stringify(payload);
    if (navigator.sendBeacon) {
      navigator.sendBeacon('/api/track', new Blob([body], { type: 'application/json' }));
    } else {
      fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true });
    }
  } catch (e) {}
})();
