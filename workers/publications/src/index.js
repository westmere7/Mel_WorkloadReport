/**
 * GCMC PublicationView — the file server (read only).
 *
 * Serves from the R2 bucket (binding PUBS):
 *   /manifest.json          the list of publications and their language variants
 *   /covers/<slug>.jpg      cover images (page 1)
 *   /pdf/<slug>.pdf         the PDFs — in the browser, or ?download=<name> to save them
 *
 * Range requests are passed through, so a browser's PDF viewer can load a big guide page by
 * page. Downloads from R2 are free; nothing here writes to the bucket (uploads go through
 * wrangler for now).
 */

const KEY = /^(manifest\.json|covers\/[a-z0-9-]+\.jpg|pdf\/[a-z0-9-]+\.pdf)$/

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Range, If-None-Match, If-Modified-Since',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, ETag, Content-Disposition',
}

/** A filename safe for Content-Disposition (letters, digits, space . _ -). */
const safeName = (s) => (s || '').replace(/[^A-Za-z0-9 ._-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 120)

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Max-Age': '86400' } })
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: CORS })
    }

    const url = new URL(request.url)
    const key = decodeURIComponent(url.pathname.slice(1))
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
