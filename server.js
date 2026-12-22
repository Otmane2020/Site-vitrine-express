require('dotenv').config();
const express = require('express');
const cookieSession = require('cookie-session');
const path = require('path');
const fs = require('fs');
const { initDb } = require('./src/db');
const blogRoutes = require('./src/routes/blog');

const app = express();
const PORT = process.env.PORT || 3000;
const SITE_URL = process.env.BASE_URL || 'https://webify-app.com';

// Body parsers — webhook needs raw body
app.use('/webhook', express.raw({ type: 'application/json' }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Session dans un cookie signé : sur Vercel (serverless) une session en mémoire
// se perd d'une requête à l'autre, ce qui déconnectait l'admin.
app.set('trust proxy', 1);
app.use(cookieSession({
  name: 'webify_admin',
  keys: [process.env.SESSION_SECRET || 'dev-secret-change-me'],
  maxAge: 24 * 60 * 60 * 1000,
  httpOnly: true,
  sameSite: 'lax',
  secure: process.env.NODE_ENV === 'production'
}));

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// SSR meta tags + Article JSON-LD for individual blog posts (the /blog list
// page stays client-rendered — only single-article pages need per-URL
// metadata for crawlers that don't execute JS).
const BLOG_REDIRECTS = require('./src/blog-redirects');

// Rendu côté serveur du blog : Google et les robots IA (qui n'exécutent pas
// le JavaScript) reçoivent le vrai contenu (titre H1, texte, liens), pas un
// gabarit vide rempli ensuite par le navigateur.
function blogTemplate() {
  return fs.readFileSync(path.join(__dirname, 'public', 'blog.html'), 'utf8');
}
function articleCardHtml(a) {
  const img = a.coverUrl || a.image;
  return `<a href="/blog/${escapeHtml(a.slug)}" class="article-card">
          <div class="article-card-image">${img ? `<img src="${escapeHtml(img)}" alt="${escapeHtml(a.title)}" loading="lazy" />` : escapeHtml(String(a.title || '').substring(0, 3))}</div>
          <div class="article-card-content">
            <span class="article-category">${escapeHtml(a.category || '')}</span>
            <h3>${escapeHtml(a.title)}</h3>
            <p>${escapeHtml(a.description || '')}</p>
            <div class="article-meta"><span>${escapeHtml(a.date || '')}</span><span>${escapeHtml(a.readTime || '')}</span></div>
          </div>
        </a>`;
}

app.get('/blog', async (req, res, next) => {
  try {
    const list = await blogRoutes.listArticleSummaries();
    const html = blogTemplate().replace(
      /(<div class="articles-grid" id="articles-list">)[\s\S]*?(<\/div>\s*<\/div>\s*<!-- Footer -->)/,
      (m, open, close) => `${open}\n${list.map(articleCardHtml).join('\n')}\n  ${close}`
    ).replace('</head>', '<script>window.__BLOG_SSR = true;</script>\n</head>');
    res.set('Content-Type', 'text/html');
    res.send(html);
  } catch (err) {
    console.error('⚠️  Blog SSR:', err.message);
    next();
  }
});

app.get('/blog/:slug', async (req, res, next) => {
  // Articles regroupés : redirection permanente vers l'article principal
  const target = BLOG_REDIRECTS[req.params.slug];
  if (target) return res.redirect(301, `/blog/${target}`);
  const article = await blogRoutes.findArticleBySlug(req.params.slug);
  if (!article) {
    // Vraie 404 (pas une page 200 « article non trouvé » que Google indexerait)
    return res.status(404).set('Content-Type', 'text/html').send(
      blogTemplate()
        .replace('</head>', '<meta name="robots" content="noindex" />\n</head>')
        .replace(/<div class="articles-grid" id="articles-list">[\s\S]*?<\/div>(\s*<\/div>\s*<!-- Footer -->)/,
          '<div class="articles-grid" id="articles-list"><p style="grid-column:1/-1;text-align:center">Cet article n\'existe pas ou a été déplacé. <a href="/blog">Voir tous les articles</a></p></div>$1')
        .replace('</head>', '<script>window.__BLOG_SSR = true;</script>\n</head>')
    );
  }

  const url = `${SITE_URL}/blog/${article.slug}`;
  const title = `${escapeHtml(article.title)} | Webify`;
  const description = escapeHtml(article.description || '');
  const cover = article.coverUrl || article.image || '';
  const coverAbs = cover ? (cover.startsWith('http') ? cover : SITE_URL + cover) : `${SITE_URL}/images/og-webify.jpg`;

  const jsonLd = JSON.stringify([{
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: article.title,
    description: article.description || undefined,
    image: coverAbs,
    datePublished: article.date || undefined,
    dateModified: article.date || undefined,
    inLanguage: 'fr-FR',
    mainEntityOfPage: { '@type': 'WebPage', '@id': url },
    author: { '@type': 'Organization', name: 'Webify', url: SITE_URL },
    publisher: { '@type': 'Organization', name: 'Webify', url: SITE_URL, logo: { '@type': 'ImageObject', url: `${SITE_URL}/images/logo.svg` } }
  }, {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Accueil', item: `${SITE_URL}/` },
      { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE_URL}/blog` },
      { '@type': 'ListItem', position: 3, name: article.title, item: url }
    ]
  }]).replace(/</g, '\\u003c');

  // Corps de l'article rendu dans la page (même balisage que le rendu navigateur)
  const content = article.content || '';
  const hasOwnWrapper = /<article[\s>]/i.test(content);
  const hasH1 = /<h1[\s>]/i.test(content);
  const coverHtml = cover ? `<img class="article-hero-image" src="${escapeHtml(cover)}" alt="${escapeHtml(article.title)}" />` : '';
  const titleHtml = hasH1 ? '' : `<h1>${escapeHtml(article.title)}</h1>`;
  const body = hasOwnWrapper
    ? `<div class="blog-article">${coverHtml}${content}</div>`
    : `<article class="blog-article">${coverHtml}${titleHtml}${content}</article>`;
  const back = `<p style="max-width:800px;margin:2rem auto 0"><a href="/blog">← Tous les articles</a> · <a href="/contact.html?service=audit-ia">Audit IA gratuit</a></p>`;

  const html = blogTemplate()
    .replace(/<title>.*?<\/title>/, `<title>${title}</title>`)
    .replace(/<meta name="description" content=".*?" \/>/, `<meta name="description" content="${description}" />`)
    .replace(/<meta name="keywords" content=".*?" \/>\n?/, '')
    .replace(/<link rel="canonical" href=".*?" \/>/, `<link rel="canonical" href="${url}" />`)
    .replace(/<meta property="og:type" content=".*?" \/>/, '<meta property="og:type" content="article" />')
    .replace(/<meta property="og:title" content=".*?" \/>/, `<meta property="og:title" content="${title}" />`)
    .replace(/<meta property="og:description" content=".*?" \/>/, `<meta property="og:description" content="${description}" />`)
    .replace(/<meta property="og:url" content=".*?" \/>/, `<meta property="og:url" content="${url}" />`)
    .replace(/<meta property="og:image" content=".*?" \/>/, `<meta property="og:image" content="${escapeHtml(coverAbs)}" />`)
    .replace(/<meta name="twitter:image" content=".*?" \/>/, `<meta name="twitter:image" content="${escapeHtml(coverAbs)}" />`)
    // Le bandeau « Le Blog Webify » (2e H1) n'a pas sa place sur un article
    .replace(/<!-- Header -->\s*<div class="blog-header">[\s\S]*?<\/div>\s*<\/div>/, '')
    .replace(/(<div class="container" id="blog-container">)[\s\S]*?(<\/div>\s*<!-- Footer -->)/, (m, open, close) => `${open}\n${body}\n${back}\n${close}`)
    .replace('</head>', `<script type="application/ld+json">${jsonLd}</script>\n<script>window.__BLOG_SSR = true;</script>\n</head>`);

  res.set('Content-Type', 'text/html');
  res.send(html);
});

// Dynamic sitemap — static pages + hardcoded blog posts + Ranki.ai-published
// articles. Registered before express.static so it wins over any leftover
// static sitemap.xml file in public/.
app.get('/sitemap.xml', async (req, res) => {
  const summaries = await blogRoutes.listArticleSummaries();
  const staticUrls = [
    { loc: `${SITE_URL}/`, changefreq: 'weekly', priority: '1.0' },
    { loc: `${SITE_URL}/standard-telephonique-ia`, changefreq: 'monthly', priority: '0.9' },
    { loc: `${SITE_URL}/agent-ia-whatsapp`, changefreq: 'monthly', priority: '0.9' },
    { loc: `${SITE_URL}/automatisation-taches-repetitives`, changefreq: 'monthly', priority: '0.9' },
    { loc: `${SITE_URL}/prise-de-rendez-vous-automatique`, changefreq: 'monthly', priority: '0.9' },
    { loc: `${SITE_URL}/ia-artisans-btp`, changefreq: 'monthly', priority: '0.8' },
    { loc: `${SITE_URL}/ia-sante-bien-etre`, changefreq: 'monthly', priority: '0.8' },
    { loc: `${SITE_URL}/ia-restaurants`, changefreq: 'monthly', priority: '0.8' },
    { loc: `${SITE_URL}/ia-immobilier`, changefreq: 'monthly', priority: '0.8' },
    { loc: `${SITE_URL}/contact.html`, changefreq: 'monthly', priority: '0.6' },
    { loc: `${SITE_URL}/mentions-legales`, changefreq: 'yearly', priority: '0.2' },
    { loc: `${SITE_URL}/blog`, changefreq: 'weekly', priority: '0.7' },
    { loc: `${SITE_URL}/guide-application-mobile-claude-code`, changefreq: 'monthly', priority: '0.8' },
    { loc: `${SITE_URL}/guide-application-web-chatgpt`, changefreq: 'monthly', priority: '0.8' },
    { loc: `${SITE_URL}/guide-studio-video-claude`, changefreq: 'monthly', priority: '0.8' },
    { loc: `${SITE_URL}/lire-guide-application-mobile-claude-code`, changefreq: 'monthly', priority: '0.7' }
  ];
  const articleUrls = summaries.map(a => ({
    loc: `${SITE_URL}/blog/${a.slug}`,
    lastmod: /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') ? a.date : null,
    changefreq: 'monthly',
    priority: '0.6'
  }));
  const urls = [...staticUrls, ...articleUrls]
    .map(u => `  <url>\n    <loc>${u.loc}</loc>\n${u.lastmod ? `    <lastmod>${u.lastmod}</lastmod>\n` : ''}    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`)
    .join('\n');

  res.set('Content-Type', 'application/xml');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
});

// llms.txt — machine-readable summary for LLM/AI crawlers (GEO).
app.get('/llms.txt', async (req, res) => {
  const slugs = await blogRoutes.listAllArticleSlugs();
  const articleLines = slugs.map(slug => `- ${SITE_URL}/blog/${slug}`).join('\n');
  res.set('Content-Type', 'text/plain');
  res.send(
`# Webify

> Agence IA et automatisation en France : standard téléphonique IA (répond aux appels 24h/24, prend les rendez-vous, transfère les urgences), agents IA WhatsApp et chat, automatisation des tâches répétitives, prise de rendez-vous et relances automatiques, traitement des emails et documents par l'IA, applications IA sur mesure et sites internet livrés en 48h. Audit IA gratuit, proposition sous 24h, sans engagement.

## Contact
- Téléphone : 07 59 70 37 78
- Email : contact@webify-app.com
- Audit IA gratuit : ${SITE_URL}/contact.html?service=audit-ia

## Pages principales
- ${SITE_URL}/ — présentation, offres, FAQ
- ${SITE_URL}/standard-telephonique-ia
- ${SITE_URL}/agent-ia-whatsapp
- ${SITE_URL}/automatisation-taches-repetitives
- ${SITE_URL}/prise-de-rendez-vous-automatique
- ${SITE_URL}/ia-artisans-btp
- ${SITE_URL}/ia-sante-bien-etre
- ${SITE_URL}/ia-restaurants
- ${SITE_URL}/ia-immobilier
- ${SITE_URL}/mentions-legales — mentions légales (Evolvia)
- ${SITE_URL}/contact.html — contact et devis
- ${SITE_URL}/blog — articles et guides
- ${SITE_URL}/guide-application-mobile-claude-code — guide pour créer une application mobile avec Claude Code
- ${SITE_URL}/guide-application-web-chatgpt — guide pour créer une application web avec ChatGPT

## Articles de blog
${articleLines}
`);
});

// extensions: ['html'] → adresses propres (/standard-telephonique-ia sert standard-telephonique-ia.html)
// Téléchargements sans JavaScript et sans ouverture d'un nouvel onglet.
const guideDownloads = {
  'guide-chatgpt': 'webify-guide-application-web-chatgpt.pdf',
  'guide-claude-code': 'webify-guide-application-mobile-claude-code.pdf'
};
app.get('/telecharger/:guide', (req, res, next) => {
  const name = Object.hasOwn(guideDownloads, req.params.guide) ? guideDownloads[req.params.guide] : null;
  if (!name) return next();
  res.download(path.join(__dirname, 'public', 'guides', name), name, err => {
    if (!err) return;
    if (res.headersSent) return next(err);
    // Les hébergeurs peuvent servir les fichiers publics en dehors du runtime.
    return res.redirect('/guides/' + name);
  });
});
// Ancienne adresse indexée par Google (/contact/) → adresse canonique
app.get(['/contact', '/contact/'], (req, res) => {
  const q = req.originalUrl.indexOf('?');
  res.redirect(301, '/contact.html' + (q >= 0 ? req.originalUrl.slice(q) : ''));
});
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// Config publique (pixel Meta, etc.)
app.get('/api/config', (req, res) => {
  res.json({ metaPixelId: process.env.META_PIXEL_ID || null });
});

// Balise de suivi des visites (public/js/track.js) → table page_views
const BOT_RE = /bot|crawl|spider|slurp|preview|monitor|headless|lighthouse|vercel|curl|wget|python|axios|node-fetch/i;
const AI_RE = /chatgpt|openai|perplexity|claude|gemini/i;
function sourceFrom(referrer, utm) {
  // Un lien copié depuis ChatGPT garde utm_source=chatgpt.com : si le visiteur
  // arrive en fait d'un réseau social, c'est le réseau qui compte.
  if (utm && AI_RE.test(utm)) {
    if (/tiktok\./i.test(referrer || '')) return 'tiktok';
    if (/facebook\.|instagram\./i.test(referrer || '')) return 'facebook/instagram';
  }
  if (utm) return String(utm).toLowerCase().slice(0, 60);
  if (!referrer) return 'direct';
  try {
    const host = new URL(referrer).hostname.replace(/^www\./, '');
    if (host.endsWith('webify-app.com')) return 'interne';
    if (/google\./.test(host)) return 'google';
    if (/facebook|fb\.|instagram|l\.messenger/.test(host)) return 'facebook/instagram';
    if (/tiktok\./.test(host)) return 'tiktok';
    if (/bing\./.test(host)) return 'bing';
    if (/linkedin/.test(host)) return 'linkedin';
    if (/chatgpt|openai|perplexity|claude|gemini/.test(host)) return 'IA (' + host + ')';
    return host.slice(0, 60);
  } catch { return 'direct'; }
}
app.post('/api/track', express.text({ type: '*/*' }), async (req, res) => {
  res.status(204).end();
  try {
    const ua = req.get('user-agent') || '';
    if (BOT_RE.test(ua)) return;
    if (req.session && req.session.admin) return; // visites de l'admin
    const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const path = String(b.path || '/').slice(0, 300);
    if (path.startsWith('/admin')) return;
    const { run } = require('./src/db');
    await run(
      'INSERT INTO page_views (path, referrer, source, visitor_id, session_id, country, device) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [path, String(b.referrer || '').slice(0, 500), sourceFrom(b.referrer, b.utm_source),
       String(b.visitor_id || '').slice(0, 64), String(b.session_id || '').slice(0, 64),
       req.get('x-vercel-ip-country') || null, b.device === 'mobile' ? 'mobile' : 'desktop']
    );
  } catch (err) {
    console.error('⚠️  Track:', err.message);
  }
});

// Clics de contact (public/js/track.js) → table contact_clicks
const CLICK_KINDS = ['appel', 'whatsapp', 'email', 'devis', 'demo'];
app.post('/api/click', async (req, res) => {
  try {
    const b = req.body || {};
    if (!(req.session && req.session.admin) && !BOT_RE.test(req.get('user-agent') || '') && CLICK_KINDS.includes(b.kind)) {
      const { run } = require('./src/db');
      await run('INSERT INTO contact_clicks (kind, path, source) VALUES (?, ?, ?)',
        [b.kind, String(b.path || '/').slice(0, 300), String(b.source || 'direct').slice(0, 60)]);
    }
  } catch (err) {
    console.error('⚠️  Click:', err.message);
  }
  res.status(204).end();
});

// Ping de santé : appelé toutes les 5 min par un cron Neon (fonction "webifyping")
// pour que la base Supabase ne se mette pas en veille.
app.get('/api/health', async (req, res) => {
  const { get } = require('./src/db');
  const t0 = Date.now();
  // Identifiant du projet Supabase utilisé (pas un secret : c'est le sous-domaine public)
  let supabase_project = null;
  try { supabase_project = new URL(process.env.SUPABASE_URL).hostname; } catch { supabase_project = process.env.SUPABASE_URL ? 'URL invalide' : 'non définie'; }
  try {
    const row = await get('SELECT COUNT(*) as c FROM leads');
    res.json({ ok: true, db: 'up', supabase_project, leads: row ? row.c : null, ms: Date.now() - t0 });
  } catch (err) {
    console.error('❌ Health DB:', err.message);
    res.status(503).json({ ok: false, db: 'down', supabase_project, error: err.message, ms: Date.now() - t0 });
  }
});

// Routes
app.use('/api/init', require('./src/routes/init'));
app.use('/api/orders', require('./src/routes/orders'));
app.use('/api/payment', require('./src/routes/payment'));
app.use('/api/admin', require('./src/routes/admin'));
app.use('/api/blog', blogRoutes);
app.use('/api/leads', require('./src/routes/leads'));
app.use('/oauth', require('./src/routes/oauth-google'));
app.use('/webhook', require('./src/routes/webhook'));

// SPA fallback for admin panel
app.get('/admin*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});
app.get('/tracking*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'tracking.html'));
});
app.get('/blog*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'blog.html'));
});
app.get('/success', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'success.html'));
});
app.get('/connect', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'connect.html'));
});
app.get('/contact*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'contact.html'));
});

initDb();

app.listen(PORT, () => {
  console.log(`✅ Site Vitrine Express démarré sur http://localhost:${PORT}`);
  console.log(`📊 Admin: http://localhost:${PORT}/admin`);
});
