/**
 * Timothy's Browser — Proxy Backend Server
 * Node.js + Express
 * 
 * This server fetches pages on behalf of the browser,
 * rewrites all URLs in HTML/CSS/JS to route back through the proxy,
 * and handles cookies/sessions per user.
 */

const express = require('express');
const fetch = (...args) => import('node-fetch').then(({default: f}) => f(...args));
const path = require('path');
const { URL } = require('url');

const app = express();
const PORT = process.env.PORT || 8080;

// ── CORS: allow any origin (needed for iframe embedding) ──────────────────────
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS,PATCH');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ── Serve the frontend ────────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname, 'public')));

// ── Session cookie store (in-memory, good enough for personal use) ─────────────
const sessions = {}; // sessionId -> { cookies: Map<domain, cookieStr> }

function getSession(id) {
  if (!id) return null;
  if (!sessions[id]) sessions[id] = { cookies: {} };
  return sessions[id];
}

// ── URL rewriting helpers ─────────────────────────────────────────────────────
/**
 * Rewrites a URL found in HTML/CSS to go through our proxy.
 * Handles relative, absolute, and protocol-relative URLs.
 */
function rewriteUrl(rawUrl, baseUrl, proxyBase) {
  if (!rawUrl || rawUrl.startsWith('data:') || rawUrl.startsWith('blob:') || rawUrl.startsWith('javascript:') || rawUrl.startsWith('#')) {
    return rawUrl;
  }
  try {
    const absolute = new URL(rawUrl, baseUrl).href;
    return proxyBase + encodeURIComponent(absolute);
  } catch {
    return rawUrl;
  }
}

/**
 * Rewrites all URLs in HTML to go through the proxy.
 */
function rewriteHtml(html, baseUrl, proxyBase) {
  // Rewrite href, src, action, srcset attributes
  html = html.replace(/(href|src|action)=["']([^"']+)["']/gi, (match, attr, url) => {
    if (url.startsWith('data:') || url.startsWith('javascript:') || url.startsWith('#') || url.startsWith('mailto:')) return match;
    const rewritten = rewriteUrl(url, baseUrl, proxyBase);
    return `${attr}="${rewritten}"`;
  });

  // Rewrite srcset
  html = html.replace(/srcset=["']([^"']+)["']/gi, (match, srcset) => {
    const rewritten = srcset.split(',').map(part => {
      const [url, descriptor=''] = part.trim().split(/\s+/);
      return rewriteUrl(url, baseUrl, proxyBase) + (descriptor ? ' '+descriptor : '');
    }).join(', ');
    return `srcset="${rewritten}"`;
  });

  // Rewrite CSS url() inside <style> tags
  html = html.replace(/<style[^>]*>([\s\S]*?)<\/style>/gi, (match, css) => {
    const rewrittenCss = rewriteCss(css, baseUrl, proxyBase);
    return match.replace(css, rewrittenCss);
  });

  // Inject base tag and our proxy script
  const injected = `
<base href="${baseUrl}">
<script>
// Timothy's Browser proxy interceptor
(function() {
  const _open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function(method, url, ...args) {
    try {
      const abs = new URL(url, '${baseUrl}').href;
      if (!abs.startsWith('${new URL(baseUrl).origin}') && !url.startsWith('/proxy')) {
        url = '${proxyBase}' + encodeURIComponent(abs);
      }
    } catch(e) {}
    return _open.call(this, method, url, ...args);
  };
  const _fetch = window.fetch;
  window.fetch = function(input, init) {
    try {
      if (typeof input === 'string') {
        const abs = new URL(input, '${baseUrl}').href;
        input = '${proxyBase}' + encodeURIComponent(abs);
      }
    } catch(e) {}
    return _fetch(input, init);
  };
})();
</script>
`;

  // Insert after <head> or at the very start
  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/(<head[^>]*>)/i, '$1' + injected);
  } else {
    html = injected + html;
  }

  return html;
}

function rewriteCss(css, baseUrl, proxyBase) {
  return css.replace(/url\(['"]?([^'")]+)['"]?\)/gi, (match, url) => {
    if (url.startsWith('data:')) return match;
    const rewritten = rewriteUrl(url, baseUrl, proxyBase);
    return `url("${rewritten}")`;
  });
}

// ── PROXY ROUTE ───────────────────────────────────────────────────────────────
app.get('/proxy', async (req, res) => {
  const targetUrl = req.query.url;
  const sessionId = req.query.session || req.headers['x-session-id'];

  if (!targetUrl) {
    return res.status(400).send('Missing ?url= parameter');
  }

  // Validate URL
  let parsedUrl;
  try {
    parsedUrl = new URL(targetUrl);
  } catch {
    return res.status(400).send('Invalid URL');
  }

  const proxyBase = `${req.protocol}://${req.get('host')}/proxy?url=`;
  const session = getSession(sessionId);

  // Build request headers that mimic a real Chrome browser
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept-Encoding': 'gzip, deflate, br',
    'Upgrade-Insecure-Requests': '1',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Cache-Control': 'max-age=0',
  };

  // Add session cookies if we have them
  if (session && session.cookies[parsedUrl.hostname]) {
    headers['Cookie'] = session.cookies[parsedUrl.hostname];
  }

  try {
    const response = await fetch(targetUrl, {
      method: req.method,
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
    });

    // Store Set-Cookie headers in session
    if (session) {
      const setCookies = response.headers.raw()['set-cookie'];
      if (setCookies) {
        const cookieStr = setCookies.map(c => c.split(';')[0]).join('; ');
        session.cookies[parsedUrl.hostname] = cookieStr;
      }
    }

    const contentType = response.headers.get('content-type') || '';

    // Forward safe headers
    const forwardHeaders = ['content-type', 'cache-control', 'last-modified', 'etag'];
    forwardHeaders.forEach(h => {
      const v = response.headers.get(h);
      if (v) res.setHeader(h, v);
    });

    // Remove headers that block iframe embedding
    res.removeHeader('X-Frame-Options');
    res.removeHeader('Content-Security-Policy');
    res.removeHeader('X-Content-Type-Options');

    // Rewrite HTML
    if (contentType.includes('text/html')) {
      let html = await response.text();
      html = rewriteHtml(html, targetUrl, proxyBase);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(html);
    }

    // Rewrite CSS
    if (contentType.includes('text/css')) {
      const css = await response.text();
      res.setHeader('Content-Type', contentType);
      return res.send(rewriteCss(css, targetUrl, proxyBase));
    }

    // Pass through everything else (images, fonts, JS, etc.)
    res.status(response.status);
    const buffer = await response.buffer();
    return res.send(buffer);

  } catch (err) {
    console.error('[proxy error]', targetUrl, err.message);
    res.status(502).send(`
      <html><body style="font-family:sans-serif;padding:40px;background:#202124;color:#e8eaed">
        <h2 style="color:#f28b82">⚠️ Proxy Error</h2>
        <p>Could not load: <code style="color:#8ab4f8">${targetUrl}</code></p>
        <p style="color:#9aa0a6">${err.message}</p>
        <button onclick="history.back()" style="margin-top:20px;padding:8px 20px;background:#8ab4f8;border:none;border-radius:20px;cursor:pointer;font-weight:600">Go Back</button>
      </body></html>
    `);
  }
});

// ── SESSION API ───────────────────────────────────────────────────────────────
app.post('/session/new', (req, res) => {
  const id = require('crypto').randomBytes(12).toString('hex');
  sessions[id] = { cookies: {}, createdAt: Date.now() };
  res.json({ sessionId: id });
});

app.delete('/session/:id', (req, res) => {
  delete sessions[req.params.id];
  res.json({ deleted: true });
});

// ── HEALTH CHECK ──────────────────────────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({ status: 'ok', sessions: Object.keys(sessions).length, uptime: process.uptime() });
});

// ── START ─────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`\n🌐 Timothy's Browser Proxy Server`);
  console.log(`   Running at: http://localhost:${PORT}`);
  console.log(`   Proxy endpoint: http://localhost:${PORT}/proxy?url=https://example.com\n`);
});
