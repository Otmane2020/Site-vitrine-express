const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const { run, get, all } = require('../db');

const requireAdmin = require('../requireAdmin');

router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    // Identifiants définis dans les variables Vercel ADMIN_EMAIL / ADMIN_PASSWORD
    const envEmail = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
    const envPass = process.env.ADMIN_PASSWORD || '';
    if (envEmail && envPass && String(email || '').trim().toLowerCase() === envEmail && password === envPass) {
      req.session.admin = { id: 0, email: process.env.ADMIN_EMAIL.trim() };
      return res.json({ success: true, email: req.session.admin.email });
    }

    const admin = await get('SELECT * FROM admins WHERE email = ?', [email]);
    if (!admin || !bcrypt.compareSync(password, admin.password)) {
      return res.status(401).json({ error: 'Identifiants invalides' });
    }
    req.session.admin = { id: admin.id, email: admin.email };
    res.json({ success: true, email: admin.email });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

router.post('/logout', (req, res) => {
  req.session = null;
  res.json({ success: true });
});

router.get('/me', requireAdmin, (req, res) => {
  res.json({ email: req.session.admin.email });
});

router.get('/orders', requireAdmin, async (req, res) => {
  try {
    const { status, search } = req.query;
    let sql = 'SELECT * FROM orders WHERE 1=1';
    const params = [];
    if (status && status !== 'all') { sql += ' AND status = ?'; params.push(status); }
    if (search) {
      sql += ' AND (client_name LIKE ? OR client_email LIKE ? OR tracking_code LIKE ? OR business_name LIKE ?)';
      const s = `%${search}%`;
      params.push(s, s, s, s);
    }
    sql += ' ORDER BY created_at DESC';
    res.json(await all(sql, params));
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

router.get('/orders/:id', requireAdmin, async (req, res) => {
  try {
    const order = await get('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!order) return res.status(404).json({ error: 'Commande introuvable' });
    const events = await all('SELECT * FROM order_events WHERE order_id = ? ORDER BY created_at ASC', [order.id]);
    res.json({ ...order, events });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

const STATUS_LABELS = {
  new: 'Demande reçue',
  in_progress: 'Création en cours',
  review: 'Aperçu disponible — en attente de votre validation',
  awaiting_payment: 'En attente de paiement',
  paid: 'Paiement reçu',
  delivered: 'Site mis en ligne',
  completed: 'Projet terminé',
  cancelled: 'Commande annulée'
};

router.patch('/orders/:id/status', requireAdmin, async (req, res) => {
  const { status, message, preview_url, delivery_url } = req.body;
  if (!Object.keys(STATUS_LABELS).includes(status)) {
    return res.status(400).json({ error: 'Statut invalide' });
  }

  try {
    const order = await get('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!order) return res.status(404).json({ error: 'Commande introuvable' });

    let sql = 'UPDATE orders SET status = ?';
    const params = [status];

    if (preview_url) { sql += ', preview_url = ?'; params.push(preview_url); }
    if (status === 'delivered') {
      if (delivery_url) { sql += ', delivery_url = ?'; params.push(delivery_url); }
      sql += ", delivered_at = COALESCE(delivered_at, datetime('now'))";
    }
    sql += ' WHERE id = ?';
    params.push(req.params.id);
    await run(sql, params);

    await run('INSERT INTO order_events (order_id, status, message) VALUES (?, ?, ?)',
      [req.params.id, status, message || STATUS_LABELS[status]]);

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// POST /api/admin/orders/:id/payment-link — génère le lien de paiement Stripe
router.post('/orders/:id/payment-link', requireAdmin, async (req, res) => {
  try {
    const order = await get('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    if (!order) return res.status(404).json({ error: 'Commande introuvable' });
    if (order.payment_status === 'paid') return res.status(400).json({ error: 'Commande déjà payée' });

    const baseUrl = process.env.BASE_URL || `http://localhost:${process.env.PORT || 3000}`;
    const options = JSON.parse(order.options || '[]');

    const session = await stripe.checkout.sessions.create({
      payment_method_types: ['card'],
      line_items: [{
        price_data: {
          currency: 'eur',
          product_data: {
            name: `Site vitrine — ${order.business_name}`,
            description: `Création de site vitrine (${order.tracking_code})${options.length ? ' + options' : ''}`
          },
          unit_amount: order.amount
        },
        quantity: 1
      }],
      mode: 'payment',
      customer_email: order.client_email,
      metadata: { order_id: order.id, tracking_code: order.tracking_code },
      success_url: `${baseUrl}/success?session_id={CHECKOUT_SESSION_ID}&tracking=${order.tracking_code}`,
      cancel_url: `${baseUrl}/tracking?code=${order.tracking_code}`,
      locale: 'fr'
    });

    await run(`UPDATE orders SET stripe_session_id = ?, payment_link = ?, status = 'awaiting_payment' WHERE id = ?`,
      [session.id, session.url, order.id]);

    await run('INSERT INTO order_events (order_id, status, message) VALUES (?, ?, ?)',
      [order.id, 'awaiting_payment', `Votre site est prêt ! Réglez ${(order.amount / 100).toFixed(0)}€ pour le mettre en ligne.`]);

    res.json({ success: true, payment_link: session.url });
  } catch (err) {
    console.error('Stripe error:', err.message);
    res.status(500).json({ error: 'Erreur création lien de paiement' });
  }
});

router.patch('/orders/:id/notes', requireAdmin, async (req, res) => {
  try {
    await run('UPDATE orders SET notes = ? WHERE id = ?', [req.body.notes, req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// GET /api/admin/leads — demandes de devis (formulaire contact + landing Ads)
// Filtrage fait en JS : le mini-ORM db.js ne gère pas LIKE côté Supabase.
router.get('/leads', requireAdmin, async (req, res) => {
  try {
    const { search, source } = req.query;
    let leads = await all('SELECT * FROM leads ORDER BY created_at DESC');
    if (source && source !== 'all') leads = leads.filter(l => (l.source || 'direct') === source);
    if (search) {
      const q = String(search).toLowerCase();
      leads = leads.filter(l => [l.name, l.email, l.phone, l.business, l.source]
        .some(v => String(v || '').toLowerCase().includes(q)));
    }
    res.json(leads);
  } catch (err) {
    console.error('❌ Admin leads:', err.message);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Visites utiles : sans les appareils de l'admin ni les robots probables, avec la vraie source.
// Robot probable = une seule page vue, sans provenance, depuis la Chine ou Singapour.
// Rien n'est supprimé de page_views, le tri se fait ici.
const VISITS_CTE = `WITH v AS (
    SELECT visitor_id,
      visitor_id IN (SELECT visitor_id FROM excluded_visitors) AS mine,
      (COUNT(*) = 1 AND MAX(COALESCE(referrer, '')) = '' AND MAX(country) IN ('CN', 'SG')) AS bot
    FROM page_views GROUP BY visitor_id
  ), pv AS (
    SELECT p.path, p.visitor_id, p.country, p.created_at,
      CASE WHEN p.source ~* 'chatgpt|openai|perplexity|claude|gemini|tiktok' AND p.referrer ~* 'tiktok[.]' THEN 'tiktok'
           WHEN p.source ~* 'chatgpt|openai|perplexity|claude|gemini' AND p.referrer ~* '(facebook|instagram)[.]' THEN 'facebook/instagram'
           ELSE p.source END AS source
    FROM page_views p JOIN v USING (visitor_id) WHERE NOT v.mine AND NOT v.bot
  )`;

// GET /api/admin/visits — statistiques de visites (balise public/js/track.js, Postgres/Neon)
router.get('/visits', requireAdmin, async (req, res) => {
  try {
    const [summary, daily, pages, sources, countries, hidden] = await Promise.all([
      get(`${VISITS_CTE} SELECT
        COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now())) AS today,
        COUNT(DISTINCT visitor_id) FILTER (WHERE created_at >= date_trunc('day', now())) AS today_visitors,
        COUNT(*) FILTER (WHERE created_at >= now() - interval '7 days') AS week,
        COUNT(DISTINCT visitor_id) FILTER (WHERE created_at >= now() - interval '7 days') AS week_visitors,
        COUNT(*) FILTER (WHERE created_at >= now() - interval '30 days') AS month,
        COUNT(DISTINCT visitor_id) FILTER (WHERE created_at >= now() - interval '30 days') AS month_visitors,
        COUNT(*) AS total
        FROM pv`),
      all(`${VISITS_CTE} SELECT to_char(d, 'YYYY-MM-DD') AS day, COUNT(pv.visitor_id) AS views, COUNT(DISTINCT pv.visitor_id) AS visitors
        FROM generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') AS d
        LEFT JOIN pv ON pv.created_at >= d AND pv.created_at < d + interval '1 day'
        GROUP BY d ORDER BY d`),
      all(`${VISITS_CTE} SELECT path, COUNT(*) AS views FROM pv WHERE created_at >= now() - interval '30 days' GROUP BY path ORDER BY views DESC LIMIT 8`),
      all(`${VISITS_CTE} SELECT source, COUNT(DISTINCT visitor_id) AS visitors FROM pv WHERE created_at >= now() - interval '30 days' AND source <> 'interne' GROUP BY source ORDER BY visitors DESC LIMIT 8`),
      all(`${VISITS_CTE} SELECT COALESCE(country, '') AS country, COUNT(DISTINCT visitor_id) AS visitors FROM pv WHERE created_at >= now() - interval '30 days' GROUP BY 1 ORDER BY visitors DESC LIMIT 8`),
      get(`${VISITS_CTE} SELECT COUNT(DISTINCT p.visitor_id) FILTER (WHERE v.mine) AS mine, COUNT(DISTINCT p.visitor_id) FILTER (WHERE v.bot AND NOT v.mine) AS bots
        FROM page_views p JOIN v USING (visitor_id) WHERE p.created_at >= now() - interval '30 days'`)
    ]);
    // COUNT() renvoie des bigint (chaînes) : on convertit les nombres
    const num = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v]));
    res.json({ summary: num(summary), daily: daily.map(num), pages: pages.map(num), sources: sources.map(num), countries: countries.map(num), hidden: num(hidden) });
  } catch (err) {
    console.error('❌ Admin visits:', err.message);
    res.json({ summary: null, daily: [], pages: [], sources: [], countries: [], hidden: {}, error: 'Statistiques indisponibles' });
  }
});

// POST /api/admin/exclude-me — cet appareil est celui de l'admin : ses visites ne comptent plus
router.post('/exclude-me', requireAdmin, async (req, res) => {
  const id = String((req.body && req.body.visitor_id) || '').slice(0, 64);
  try {
    if (id) await run('INSERT INTO excluded_visitors (visitor_id) VALUES (?) ON CONFLICT DO NOTHING', [id]);
    res.json({ success: true });
  } catch (err) {
    console.error('❌ Exclude:', err.message);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

router.get('/clicks', requireAdmin, async (req, res) => {
  try {
    const rows = await all(`SELECT kind, COUNT(*) AS clicks FROM contact_clicks WHERE created_at >= now() - interval '30 days' GROUP BY kind ORDER BY clicks DESC`);
    res.json(rows.map(r => ({ kind: r.kind, clicks: Number(r.clicks) })));
  } catch (err) {
    console.error('❌ Admin clicks:', err.message);
    res.json([]);
  }
});

router.get('/stats', requireAdmin, async (req, res) => {
  try {
    const [total, inProgress, awaiting, paid, delivered, revenue, leads] = await Promise.all([
      get("SELECT COUNT(*) as c FROM orders"),
      get("SELECT COUNT(*) as c FROM orders WHERE status IN ('new','in_progress','review')"),
      get("SELECT COUNT(*) as c FROM orders WHERE status = 'awaiting_payment'"),
      get("SELECT COUNT(*) as c FROM orders WHERE payment_status = 'paid'"),
      get("SELECT COUNT(*) as c FROM orders WHERE status IN ('delivered','completed')"),
      get("SELECT COALESCE(SUM(amount), 0) as r FROM orders WHERE payment_status = 'paid'"),
      get("SELECT COUNT(*) as c FROM leads").catch(() => ({ c: 0 }))
    ]);
    res.json({
      total: total.c, inProgress: inProgress.c, awaiting: awaiting.c,
      paid: paid.c, delivered: delivered.c, revenue: revenue.r, leads: leads.c
    });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

module.exports = router;
