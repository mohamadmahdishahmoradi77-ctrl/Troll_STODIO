import dns from 'node:dns/promises';
import https from 'node:https';
import net from 'node:net';

function ipv4IsPublic(value) {
  const parts = value.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a,b,c] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) return false;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

export function isPublicIp(address) {
  const family = net.isIP(address);
  if (family === 4) return ipv4IsPublic(address);
  if (family !== 6) return false;
  const ip = address.toLowerCase().split('%')[0];
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (net.isIP(mapped) === 4) return ipv4IsPublic(mapped);
    return false;
  }
  // Accept only currently allocated global-unicast IPv6 (2000::/3). Deny
  // unspecified/loopback, ULA, link-local, multicast, documentation, 6to4,
  // and the IANA special-purpose 2001::/23 block rather than guessing public.
  const firstHextet = Number.parseInt(ip.split(':')[0], 16);
  if (!Number.isFinite(firstHextet) || firstHextet < 0x2000 || firstHextet > 0x3fff) return false;
  const parts = ip.split(':');
  const secondHextet = Number.parseInt(parts[1] || '0', 16);
  if (firstHextet === 0x2001 && secondHextet <= 0x01ff) return false;
  if (firstHextet === 0x2001 && (secondHextet === 0x0db8 || ip.startsWith('2001:db8:'))) return false;
  if (firstHextet === 0x2002 || (firstHextet === 0x3fff && secondHextet <= 0x000f)) return false;
  return true;
}

export function parsePrivateDownloadUrl(raw) {
  let url;
  try { url = new URL(String(raw || '')); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || (url.port && url.port !== '443')) return null;
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return null;
  if (net.isIP(host) && !isPublicIp(host)) return null;
  return url;
}

async function resolvePublicAddress(url) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (!isPublicIp(host)) throw new Error('PRIVATE_DOWNLOAD_HOST');
    return { address: host, family: net.isIP(host) };
  }
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records.length || records.some(record => !isPublicIp(record.address))) throw new Error('PRIVATE_DOWNLOAD_HOST');
  return records[0];
}

function safeFilename(url) {
  let name = url.pathname.split('/').filter(Boolean).pop() || 'game-download.bin';
  try { name = decodeURIComponent(name); } catch {}
  name = name.replace(/[\r\n"\\/]/g, '_').replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(0, 120).trim();
  return name || 'game-download.bin';
}

export function buildContentDisposition(rawName) {
  let name = String(rawName || 'game-download.bin')
    .replace(/[\r\n"\\/]/g, '_')
    .replace(/[^\p{L}\p{N}._ -]/gu, '_')
    .slice(0, 120).trim() || 'game-download.bin';
  const fallback = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\;]/g, '_').trim() || 'game-download.bin';
  const encoded = encodeURIComponent(name).replace(/[!'()*]/g, character => '%' + character.charCodeAt(0).toString(16).toUpperCase());
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function sendFailure(res, status, code) {
  if (!res.headersSent && !res.writableEnded) res.status(status).json({ error: code });
  else if (!res.destroyed) res.destroy();
}

export async function streamPrivateDownload(rawUrl, req, res, redirects = 0) {
  const url = parsePrivateDownloadUrl(rawUrl);
  if (!url || redirects > 3) return sendFailure(res, 410, 'DOWNLOAD_UNAVAILABLE');
  let address;
  try { address = await resolvePublicAddress(url); }
  catch { return sendFailure(res, 410, 'DOWNLOAD_UNAVAILABLE'); }

  return new Promise(resolve => {
    let settled = false;
    const done = () => { if (!settled) { settled = true; resolve(); } };
    const lookup = (_hostname, options, callback) => {
      if (options?.all) callback(null, [address]);
      else callback(null, address.address, address.family);
    };
    const upstream = https.request({
      protocol: 'https:', hostname: url.hostname.replace(/^\[|\]$/g, ''), port: 443,
      path: `${url.pathname}${url.search}`, method: 'GET', servername: net.isIP(url.hostname.replace(/^\[|\]$/g, '')) ? undefined : url.hostname,
      lookup, headers: { 'User-Agent': 'GAME-TROLL-Private-Download/1.0', 'Accept': 'application/octet-stream,*/*', ...(typeof req.headers.range === 'string' && /^bytes=\d*-\d*(,\d*-\d*)*$/.test(req.headers.range) ? { Range: req.headers.range } : {}) },
    }, response => {
      const code = Number(response.statusCode || 0);
      if ([301,302,303,307,308].includes(code)) {
        const location = response.headers.location;
        response.resume();
        if (!location) { sendFailure(res, 502, 'DOWNLOAD_UPSTREAM_ERROR'); done(); return; }
        let next;
        try { next = new URL(location, url); } catch { sendFailure(res, 502, 'DOWNLOAD_UPSTREAM_ERROR'); done(); return; }
        streamPrivateDownload(next.href, req, res, redirects + 1).then(done);
        return;
      }
      if (code !== 200 && code !== 206) {
        response.resume(); sendFailure(res, 502, 'DOWNLOAD_UPSTREAM_ERROR'); done(); return;
      }
      res.status(code);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', buildContentDisposition(safeFilename(url)));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store, private');
      if (response.headers['content-length'] && /^\d+$/.test(response.headers['content-length'])) res.setHeader('Content-Length', response.headers['content-length']);
      if (response.headers['content-range']) res.setHeader('Content-Range', response.headers['content-range']);
      if (response.headers['accept-ranges']) res.setHeader('Accept-Ranges', response.headers['accept-ranges']);
      response.on('aborted', () => { sendFailure(res, 502, 'DOWNLOAD_UPSTREAM_ERROR'); done(); });
      response.on('error', () => { sendFailure(res, 502, 'DOWNLOAD_UPSTREAM_ERROR'); done(); });
      response.on('end', done);
      response.pipe(res);
    });
    upstream.setTimeout(30000, () => upstream.destroy(new Error('DOWNLOAD_TIMEOUT')));
    upstream.on('error', () => { sendFailure(res, 502, 'DOWNLOAD_UPSTREAM_ERROR'); done(); });
    res.once('close', () => { if (!res.writableEnded) upstream.destroy(); });
    upstream.end();
  });
}
