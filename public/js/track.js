// Balise de suivi des visites Webify : envoie une page vue à /api/track.
// Pas de cookie : un identifiant anonyme aléatoire est gardé dans le navigateur.
(function () {
  try {
    if (navigator.webdriver) return;
    // Appareil de l'admin (posé par /admin) : ses visites ne comptent pas
    try { if (localStorage.getItem('wf_internal')) return; } catch (e) {}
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

// Clics de contact (appel, WhatsApp, email, bouton devis) → /api/click
(function () {
  var src = '';
  try {
    var p = new URLSearchParams(location.search);
    var ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : '';
    var found = p.get('utm_source') || (p.get('gclid') ? 'google-ads' : p.get('fbclid') ? 'facebook' : '') ||
      (ref && ref !== location.hostname.replace(/^www\./, '') ? ref : '');
    // Première source de la session, pour savoir d'où vient chaque devis
    src = sessionStorage.getItem('wf_src') || found || 'direct';
    sessionStorage.setItem('wf_src', src);
  } catch (e) { src = src || 'direct'; }
  window.wfLeadSource = function () {
    return ('contact · ' + src).slice(0, 100);
  };

  document.addEventListener('click', function (e) {
    try {
      var a = e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      var h = a.getAttribute('href');
      var kind = /^tel:/.test(h) ? 'appel' : /wa\.me|api\.whatsapp/.test(h) ? 'whatsapp' : /^mailto:/.test(h) ? 'email' : /\/contact(\.html)?([?#]|$)|^#audit$/.test(h) ? 'devis' : '';
      if (!kind || navigator.webdriver) return;
      try { if (localStorage.getItem('wf_internal')) return; } catch (e) {}
      var body = JSON.stringify({ kind: kind, path: location.pathname, source: src });
      if (navigator.sendBeacon) navigator.sendBeacon('/api/click', new Blob([body], { type: 'application/json' }));
      else fetch('/api/click', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body, keepalive: true });
    } catch (err) {}
  }, true);
})();
