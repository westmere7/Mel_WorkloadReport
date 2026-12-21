/**
 * GCMC PublicationShelf — the file server (read only).
 *
 * Serves from the R2 bucket (binding PUBS):
 *   /manifest.json          the list of publications and their language variants
 *   /covers/<slug>.jpg      cover images (page 1)
 *   /pdf/<slug>.pdf         the PDFs — in the browser, or ?download=<name> to save them
 *
 * Range requests are passed through, so a browser's PDF viewer can load a big guide page by
 * page. Downloads from R2 are free.
 *
 * Writes need a PASS from the Supabase function `publication-upload` (signed with the secret
 * the two share — UPLOAD_SECRET here): headers X-Pass-Exp + X-Pass-Sig, good for one operation
 * on one file for 15 minutes.
 *   PUT    /pdf/<slug>.pdf | /covers/<slug>.jpg   upload (size and type must match the pass)
 *   DELETE /pdf/<slug>.pdf | /covers/<slug>.jpg   remove
 *   GET    /?list                                 every file (for cleaning up unused ones)
 *
 * INSIGHTS (anonymous view tracking for the dashboard, VideoView and PublicationShelf):
 *   POST /v   a JSON array of events (sent as text/plain, so no preflight). Each is checked,
 *             given the visitor's rough location from Cloudflare (country, region, city,
 *             lat/lon rounded to ~10 km — never the IP) and added to Supabase's insight_events
 *             with the public anon key (insert-only for that role). Secrets: SUPABASE_URL,
 *             SUPABASE_ANON_KEY.
 *
 * VIDEO SIZE (VideoView sizes its player to each video's exact proportions — no black bars):
 *   GET /yt?id=<11-char YouTube id>   → { width, height, title, description, publishedAt }: the
 *             player size the official YouTube Data API reports (the video's true proportions),
 *             plus its YouTube title, description and publish date. Secret: YOUTUBE_API_KEY
 *             (Google Cloud project "GCMC VideoView", key limited to the YouTube Data API v3).
 *             Answers are cached for 30 days; the key never leaves the Worker.
 */

const KEY = /^(manifest\.json|covers\/[a-z0-9-]+\.jpg|pdf\/[a-z0-9-]+\.pdf)$/
/** What can be written (never manifest.json). */
const WRITABLE = /^(pdf\/[a-z0-9-]{3,120}\.pdf|covers\/[a-z0-9-]{3,120}\.jpg)$/
const MAX_BYTES = 100 * 1024 * 1024

const enc = new TextEncoder()
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
async function hmac(secret, message) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(message)))
}
/** Constant-time compare. */
const same = (a, b) => typeof a === 'string' && a.length === b.length && [...a].reduce((d, c, i) => d | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0
/** Is this request's pass valid for op / key / size / type? */
async function passOk(request, env, op, key, size, type) {
  if (!env.UPLOAD_SECRET) return false
  const exp = Number(request.headers.get('X-Pass-Exp'))
  const sig = request.headers.get('X-Pass-Sig') || ''
  if (!(exp > Date.now() / 1000)) return false
  return same(sig, await hmac(env.UPLOAD_SECRET, `${op}\n${key}\n${size}\n${type}\n${exp}`))
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Range, If-None-Match, If-Modified-Since, Content-Type, X-Pass-Exp, X-Pass-Sig',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, ETag, Content-Disposition',
}

// ── Insights ──
const APPS = new Set(['dash', 'vv', 'pv'])
const KINDS = new Set(['view', 'time', 'video_open', 'video_time', 'pub_open', 'pub_time', 'pub_download'])
const DEVICES = new Set(['mobile', 'tablet', 'desktop'])
const str = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null)
const id = (v) => (typeof v === 'string' && /^[A-Za-z0-9_-]{8,40}$/.test(v) ? v : null)
const round1 = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null)
async function insights(request, env) {
  const ok = new Response(null, { status: 204, headers: CORS })
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return ok
  const body = await request.text()
  if (body.length > 20000) return new Response('Too big', { status: 413, headers: CORS })
  let list
  try {
    list = JSON.parse(body)
  } catch {
    return new Response('Bad JSON', { status: 400, headers: CORS })
  }
  if (!Array.isArray(list)) list = [list]
  const cf = request.cf || {}
  const where = {
    country: str(cf.country, 2),
    region: str(cf.region, 80),
    city: str(cf.city, 80),
    lat: round1(cf.latitude),
    lon: round1(cf.longitude),
  }
  const rows = []
  for (const e of list.slice(0, 25)) {
    if (!e || typeof e !== 'object') continue
    const visitor = id(e.visitor), session = id(e.session)
    if (!visitor || !session || !APPS.has(e.app) || !KINDS.has(e.kind)) continue
    const seconds = Number.isFinite(e.seconds) ? Math.max(0, Math.min(86400, Math.round(e.seconds))) : null
    rows.push({
      visitor,
      session,
      app: e.app,
      kind: e.kind,
      path: str(e.path, 200),
      item: str(e.item, 200),
      title: str(e.title, 200),
      seconds,
      referrer: str(e.referrer, 200),
      device: DEVICES.has(e.device) ? e.device : null,
      browser: str(e.browser, 40),
      team: e.team === true,
      ...where,
    })
  }
  if (!rows.length) return ok
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/insight_events`, {
    method: 'POST',
    headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(rows),
  })
  return res.ok ? ok : new Response('Not saved', { status: 502, headers: CORS })
}

// ── Video size ──
async function ytSize(url, env, ctx) {
  const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json', ...extra } })
  const id = url.searchParams.get('id') || ''
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return json({ error: 'bad id' }, 400)
  if (!env.YOUTUBE_API_KEY) return json({ error: 'not set up' }, 503)
  const cache = caches.default
  const key = new Request(`https://yt-info-v2.cache/${id}`)
  const hit = await cache.match(key)
  if (hit) return json(await hit.json(), 200, { 'Cache-Control': 'public, max-age=86400', 'X-Cache': 'HIT' })
  // maxWidth + maxHeight: YouTube fits the player inside 1000×1000 keeping the video's own proportions.
  const api = `https://www.googleapis.com/youtube/v3/videos?part=player,snippet&id=${id}&maxWidth=1000&maxHeight=1000&key=${encodeURIComponent(env.YOUTUBE_API_KEY)}`
  const res = await fetch(api)
  if (!res.ok) return json({ error: `youtube ${res.status}` }, 502)
  const data = await res.json()
  const item = data.items && data.items[0]
  const p = item && item.player
  const sn = (item && item.snippet) || {}
  const width = p ? Number(p.embedWidth) : 0
  const height = p ? Number(p.embedHeight) : 0
  if (!width || !height) return json({ error: 'not found' }, 404)
  const out = { width, height, title: sn.title || '', description: sn.description || '', publishedAt: sn.publishedAt || '' }
  ctx.waitUntil(cache.put(key, new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=2592000' } })))
  return json(out, 200, { 'Cache-Control': 'public, max-age=86400' })
}

/** A filename safe for Content-Disposition (letters, digits, space . _ -). */
const safeName = (s) => (s || '').replace(/[^A-Za-z0-9 ._-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 120)

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET, HEAD, PUT, DELETE, POST, OPTIONS', 'Access-Control-Max-Age': '86400' } })
    }
    const url = new URL(request.url)
    if (request.method === 'POST' && url.pathname === '/v') return insights(request, env)
    if (request.method === 'GET' && url.pathname === '/yt') return ytSize(url, env, ctx)
    const key = decodeURIComponent(url.pathname.slice(1))
    const deny = (msg, status = 403) => new Response(msg, { status, headers: { ...CORS, 'Content-Type': 'text/plain' } })

    // ── Writes (need a pass) ──
    if (request.method === 'PUT') {
      if (!WRITABLE.test(key)) return deny('Not allowed', 400)
      const size = Number(request.headers.get('Content-Length'))
      const type = (request.headers.get('Content-Type') || '').split(';')[0].trim()
      if (!(size > 0 && size <= MAX_BYTES)) return deny('Files can be up to 100 MB', 413)
      if (!(await passOk(request, env, 'put', key, size, type))) return deny('Upload pass missing or expired')
      await env.PUBS.put(key, request.body, { httpMetadata: { contentType: type } })
      return new Response(JSON.stringify({ ok: true, key, size }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
    }
    if (request.method === 'DELETE') {
      if (!WRITABLE.test(key)) return deny('Not allowed', 400)
      if (!(await passOk(request, env, 'delete', key, 0, ''))) return deny('Pass missing or expired')
      await env.PUBS.delete(key)
      return new Response(JSON.stringify({ ok: true, key }), { headers: { ...CORS, 'Content-Type': 'application/json' } })
    }
    if (request.method === 'GET' && !key && url.searchParams.has('list')) {
      if (!(await passOk(request, env, 'list', '', 0, ''))) return deny('Pass missing or expired')
      const files = []
      let cursor
      do {
        const page = await env.PUBS.list({ cursor, limit: 1000 })
        for (const o of page.objects) files.push({ key: o.key, size: o.size, uploaded: o.uploaded })
        cursor = page.truncated ? page.cursor : undefined
      } while (cursor)
      return new Response(JSON.stringify({ files }), { headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return deny('Method not allowed', 405)

    if (!key) return new Response('GCMC publications', { headers: { ...CORS, 'Content-Type': 'text/plain' } })
    if (!KEY.test(key)) return new Response('Not found', { status: 404, headers: CORS })

    const object = await env.PUBS.get(key, { range: request.headers, onlyIf: request.headers })
    if (object === null) return new Response('Not found', { status: 404, headers: CORS })

    const headers = new Headers(CORS)
    object.writeHttpMetadata(headers)
    headers.set('ETag', object.httpEtag)
    headers.set('Accept-Ranges', 'bytes')
    // The list changes when publications are added or flushed; files never change in place.
    headers.set('Cache-Control', key === 'manifest.json' ? 'public, max-age=60' : 'public, max-age=86400')
    if (key.startsWith('pdf/')) {
      const name = safeName(url.searchParams.get('download') || '')
      headers.set('Content-Disposition', url.searchParams.has('download') ? `attachment; filename="${name || key.slice(4)}"` : 'inline')
    }

    // Preconditions matched (e.g. If-None-Match): no body.
    if (!('body' in object) || !object.body) return new Response(null, { status: 304, headers })

    // A range — only when the browser asked for one (R2 reports a range object either way,
    // with its unused fields present but undefined): 206 with Content-Range.
    if (request.headers.has('range') && object.range) {
      const size = object.size
      const r = object.range
      let start, end
      if (typeof r.suffix === 'number') {
        start = Math.max(0, size - r.suffix)
        end = size - 1
      } else {
        start = typeof r.offset === 'number' ? r.offset : 0
        end = typeof r.length === 'number' ? start + r.length - 1 : size - 1
      }
      if (start !== 0 || end !== size - 1) {
        headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
        headers.set('Content-Length', String(end - start + 1))
        return new Response(request.method === 'HEAD' ? null : object.body, { status: 206, headers })
      }
    }
    headers.set('Content-Length', String(object.size))
    return new Response(request.method === 'HEAD' ? null : object.body, { headers })
  },
}
