const fs = require('fs');
const path = require('path');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');

function resolveSiteOrigin(req) {
  const configured = (process.env.PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  const forwardedProto = req.headers['x-forwarded-proto'];
  const proto =
    (typeof forwardedProto === 'string' && forwardedProto.split(',')[0].trim()) ||
    req.protocol ||
    'https';
  const host = req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function renderHtmlWithSeoTokens(filePath, req) {
  const rawHtml = fs.readFileSync(filePath, 'utf8');
  const origin = resolveSiteOrigin(req);
  const googleVerify = (process.env.GOOGLE_SITE_VERIFICATION || '').trim();
  const verificationMeta = googleVerify
    ? `<meta name="google-site-verification" content="${googleVerify.replace(/"/g, '&quot;')}" />`
    : '';

  return rawHtml
    .replace(/\{\{SITE_ORIGIN\}\}/g, origin)
    .replace('<!-- {{GOOGLE_VERIFICATION_META}} -->', verificationMeta);
}

function buildRobotsTxt(req) {
  const origin = resolveSiteOrigin(req);
  return [
    'User-agent: *',
    'Allow: /',
    'Allow: /reguli-rentz',
    'Disallow: /api/',
    'Disallow: /socket.io/',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    '',
  ].join('\n');
}

function buildSitemapXml(req) {
  const origin = resolveSiteOrigin(req);
  const today = new Date().toISOString().slice(0, 10);

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml">
  <url>
    <loc>${origin}/</loc>
    <lastmod>${today}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
    <xhtml:link rel="alternate" hreflang="ro" href="${origin}/" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${origin}/" />
  </url>
  <url>
    <loc>${origin}/reguli-rentz</loc>
    <lastmod>${today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
    <xhtml:link rel="alternate" hreflang="ro" href="${origin}/reguli-rentz" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${origin}/reguli-rentz" />
  </url>
</urlset>`;
}

function registerSeoRoutes(app) {
  const indexHtmlPath = path.join(PUBLIC_DIR, 'index.html');
  const rulesHtmlPath = path.join(PUBLIC_DIR, 'reguli-rentz.html');

  app.get(['/', '/index.html'], (req, res) => {
    if (req.path === '/index.html') {
      return res.redirect(301, '/');
    }
    const html = renderHtmlWithSeoTokens(indexHtmlPath, req);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    return res.send(html);
  });

  app.get(['/reguli-rentz', '/reguli'], (req, res) => {
    if (req.path === '/reguli') {
      return res.redirect(301, '/reguli-rentz');
    }
    const html = renderHtmlWithSeoTokens(rulesHtmlPath, req);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(html);
  });

  app.get('/robots.txt', (req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buildRobotsTxt(req));
  });

  app.get('/sitemap.xml', (req, res) => {
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buildSitemapXml(req));
  });
}

module.exports = {
  resolveSiteOrigin,
  registerSeoRoutes,
};
