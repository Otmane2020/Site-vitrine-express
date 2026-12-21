// Gabarit commun à tous les emails Webify : bannière dégradée avec le logo du
// site (même logo que la page d'accueil, en PNG car Gmail/Outlook n'affichent
// pas le SVG), carte blanche et pied de page.
const SITE_URL = process.env.BASE_URL || 'https://webify-app.com';
const LOGO_URL = `${SITE_URL}/images/logo-email.png`;

function escapeHtml(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function emailShell({ preheader = '', bodyHtml }) {
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,.06);">
        <tr>
          <td style="background:linear-gradient(135deg,#7c3aed,#ec4899);background-color:#7c3aed;padding:22px 28px;">
            <a href="${SITE_URL}" style="text-decoration:none;">
              <table role="presentation" cellpadding="0" cellspacing="0"><tr>
                <td style="vertical-align:middle;"><img src="${LOGO_URL}" width="40" height="40" alt="Webify" style="display:block;width:40px;height:40px;border:2px solid #ffffff;border-radius:12px;" /></td>
                <td style="padding-left:12px;color:#ffffff;font-size:20px;font-weight:800;vertical-align:middle;">Webify</td>
              </tr></table>
            </a>
          </td>
        </tr>
        <tr><td style="padding:28px;">
          ${bodyHtml}
        </td></tr>
        <tr>
          <td style="padding:18px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;">
            <table role="presentation" cellpadding="0" cellspacing="0"><tr>
              <td style="vertical-align:middle;"><img src="${LOGO_URL}" width="20" height="20" alt="" style="display:block;width:20px;height:20px;border:0;border-radius:5px;" /></td>
              <td style="padding-left:8px;font-size:12px;color:#94a3b8;vertical-align:middle;">© ${new Date().getFullYear()} Webify — Agence IA et automatisation · <a href="${SITE_URL}" style="color:#94a3b8;">webify-app.com</a> · <a href="mailto:contact@webify-app.com" style="color:#94a3b8;">contact@webify-app.com</a></td>
            </tr></table>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

module.exports = { emailShell, escapeHtml, LOGO_URL, SITE_URL };
