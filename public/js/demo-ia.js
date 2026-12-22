// Bouton « Parler à l'IA » : conversation vocale avec l'assistante de démonstration.
// ACTIVE = false : bouton invisible pour les visiteurs, visible avec ?demo=1 (test).
// Passer à true seulement avec une formule ElevenLabs payante : la gratuite interdit l'usage commercial.
(function () {
  var ACTIVE = false;
  var AGENT = 'agent_6801madg2jh4fp38dd5bmazc5wn3';
  var SDK = '/js/vendor/elevenlabs-client-1.39.1.js';
  if (!ACTIVE && !/[?&]demo=1(&|$)/.test(location.search)) return;
  var buttons = document.querySelectorAll('[data-demo-ia]');
  if (!buttons.length) return;

  var css = document.createElement('style');
  css.textContent =
    '.dia{border:0;padding:0;width:min(430px,calc(100% - 24px));max-height:calc(100dvh - 24px);border-radius:28px;background:#fff;color:#17102b;font:16px/1.5 "Inter Tight",system-ui,sans-serif;overflow:auto}' +
    '.dia::backdrop{background:#17102bcc}.dia-in{padding:24px 22px;display:grid;gap:14px}.dia h2{margin:0;font-size:25px;line-height:1.15;letter-spacing:-.02em;padding-right:44px;color:inherit}.dia p{margin:0;color:#5c5670}' +
    '.dia-x{position:absolute;top:14px;right:14px;width:44px;height:44px;border-radius:50%;border:0;background:#efe8fd;color:#17102b;font-size:22px;line-height:1;cursor:pointer}' +
    '.dia-o{width:104px;height:104px;border-radius:50%;margin:6px auto;background:#6d28d9;display:flex;align-items:center;justify-content:center;gap:5px}.dia-o i{width:6px;height:16px;border-radius:9px;background:#fbbf24}' +
    '.dia-o.parle i{animation:dia .8s ease-in-out infinite}.dia-o i:nth-child(2){animation-delay:.15s!important}.dia-o i:nth-child(3){animation-delay:.3s!important}.dia-o i:nth-child(4){animation-delay:.45s!important}@keyframes dia{50%{height:52px}}' +
    '.dia-s{text-align:center;font-weight:600;color:#17102b!important}.dia-l{display:grid;gap:8px;max-height:210px;overflow:auto}.dia-l:empty{display:none}.dia-l div{padding:9px 13px;border-radius:15px;background:#f3f0f9;justify-self:start;max-width:88%;font-size:15px}.dia-l .u{background:#6d28d9;color:#fff;justify-self:end}' +
    '.dia-b{min-height:54px;border:0;border-radius:99px;background:#6d28d9;color:#fff;font:600 17px/1 "Inter Tight",system-ui,sans-serif;cursor:pointer;text-decoration:none;display:flex;align-items:center;justify-content:center}.dia-b.fin{background:#b42318}.dia-b:disabled{opacity:.6}.dia-a{text-align:center;color:#6d28d9;font-weight:600;padding:8px}.dia small{color:#5c5670;font-size:13.5px}' +
    '.dia button:focus-visible,.dia a:focus-visible{outline:3px solid #fbbf24;outline-offset:2px}@media(prefers-reduced-motion:reduce){.dia-o i{animation:none!important}}';
  document.head.appendChild(css);

  var d = document.createElement('dialog');
  d.className = 'dia'; d.setAttribute('aria-labelledby', 'dia-t');
  d.innerHTML = '<div class="dia-in"><button class="dia-x" type="button" aria-label="Fermer">×</button>' +
    '<h2 id="dia-t">Appelez « Plomberie Martin »</h2><p>Faites comme si vous étiez un client. Dites par exemple : « Bonjour, j’ai une fuite sous l’évier. »</p>' +
    '<div class="dia-o" aria-hidden="true"><i></i><i></i><i></i><i></i></div><p class="dia-s" role="status">Prête à répondre</p><div class="dia-l" aria-label="Transcription"></div>' +
    '<button class="dia-b" type="button">Accepter et parler à l’IA</button><a class="dia-a" href="/contact.html?service=standard-ia" hidden>Je veux la même pour mon entreprise</a>' +
    '<small>Entreprise fictive. Vous parlez à une IA : la conversation est transcrite, gardée 30 jours et traitée par notre prestataire ElevenLabs. Ne donnez pas d’informations personnelles. <a href="/mentions-legales">Mentions légales</a></small></div>';
  document.body.appendChild(d);
  var $ = function (s) { return d.querySelector(s); };
  var orb = $('.dia-o'), st = $('.dia-s'), log = $('.dia-l'), go = $('.dia-b'), again = $('.dia-a');
  var conv = null, run = 0; // run : ignore les réponses d'un appel déjà fermé

  function idle(text) {
    conv = null; orb.classList.remove('parle'); go.disabled = false; go.classList.remove('fin');
    go.textContent = 'Rappeler'; st.textContent = text; again.hidden = false;
  }
  function stop() {
    run++; var c = conv; conv = null;
    if (c) Promise.resolve(c.endSession()).catch(function () {});
  }
  function load() {
    if (window.ElevenLabsClient) return Promise.resolve();
    return new Promise(function (ok, ko) {
      var s = document.createElement('script'); s.src = SDK; s.onload = ok;
      s.onerror = function () { s.remove(); ko(new Error('sdk')); }; document.head.appendChild(s);
    });
  }
  function count() {
    try {
      if (navigator.webdriver || localStorage.getItem('wf_internal')) return;
      navigator.sendBeacon('/api/click', new Blob([JSON.stringify({ kind: 'demo', path: location.pathname, source: sessionStorage.getItem('wf_src') || 'direct' })], { type: 'application/json' }));
    } catch (e) {}
  }
  async function start() {
    var me = ++run; log.textContent = ''; again.hidden = true; go.disabled = true; st.textContent = 'Connexion… Autorisez le micro si votre téléphone le demande.';
    var t = setTimeout(function () { if (me === run && !conv) { run++; idle('La connexion n’a pas abouti. Réessayez ou appelez-nous au 07 59 70 37 78.'); } }, 25000);
    try {
      await load();
      if (me !== run) return;
      var c = await window.ElevenLabsClient.Conversation.startSession({
        agentId: AGENT, connectionType: 'webrtc',
        onModeChange: function (m) { if (me !== run) return; var p = m.mode === 'speaking'; orb.classList.toggle('parle', p); st.textContent = p ? 'L’assistante parle' : 'Je vous écoute'; },
        onMessage: function (m) { if (me !== run || !m.message) return; var b = document.createElement('div'); if ((m.source || m.role) === 'user') b.className = 'u'; b.textContent = m.message; log.appendChild(b); log.scrollTop = log.scrollHeight; },
        onDisconnect: function () { if (me === run) { run++; idle('Appel terminé'); } }
      });
      if (me !== run) { Promise.resolve(c.endSession()).catch(function () {}); return; }
      clearTimeout(t); conv = c; go.disabled = false; go.textContent = 'Raccrocher'; go.classList.add('fin'); count();
    } catch (e) {
      if (me !== run) return; run++;
      var refus = e && /NotAllowed|Permission/i.test((e.name || '') + (e.message || ''));
      idle(refus ? 'Le micro est bloqué. Autorisez-le dans votre navigateur, puis réessayez.' : 'La démo est indisponible pour le moment. Appelez-nous au 07 59 70 37 78.');
    }
  }
  go.addEventListener('click', function () { if (conv) { stop(); idle('Appel terminé'); } else start(); });
  $('.dia-x').addEventListener('click', function () { d.close(); });
  d.addEventListener('close', function () { stop(); });
  window.addEventListener('pagehide', stop);
  buttons.forEach(function (b) {
    b.hidden = false;
    b.addEventListener('click', function () {
      log.textContent = ''; again.hidden = true; orb.classList.remove('parle'); go.disabled = false; go.classList.remove('fin');
      go.textContent = 'Accepter et parler à l’IA'; st.textContent = 'Prête à répondre'; d.showModal();
    });
  });
})();
