// Accès réservé à l'admin connecté (session signée posée par /api/admin/login)
module.exports = function requireAdmin(req, res, next) {
  if (req.session && req.session.admin) return next();
  res.status(401).json({ error: 'Non autorisé' });
};
