// Supabase Edge Function: publication-upload
// ─────────────────────────────────────────────────────────────────────────────
// The gatekeeper for PublicationView's file uploads. The files live in Cloudflare R2 behind
// the `gcmc-publications` Worker (workers/publications), which only accepts a write that
// carries a PASS signed with a secret the two of them share (PUBS_UPLOAD_SECRET here,
// UPLOAD_SECRET on the Worker). No Cloudflare keys ever reach the browser.
//
//   { action: 'session', username, password }
//       → checks the password against app_users (hashed here, so the readable hashes can't
//         be replayed) → { token } — a signed sign-in token, good for 30 days.
//   { action: 'pass', token, op: 'put' | 'delete' | 'list', key?, size?, type? }
//       → { exp, sig } — lets the Worker do ONE thing with ONE file for 15 minutes.
//
// This is a Deno function — it is NOT part of the app's `tsc --noEmit`.
// Secrets:  PUBS_UPLOAD_SECRET   (supabase secrets set PUBS_UPLOAD_SECRET=…; same value as
//                                 the Worker's UPLOAD_SECRET)
// Built-in: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
// Deploy:   npx supabase functions deploy publication-upload
//
// Note: the app's sign-in is a UX gate (see supabase/schema.sql), so this is as strong as
// that — it keeps anonymous visitors from writing to the bucket, not a hard wall.

// @ts-nocheck  (Deno runtime globals; not typechecked by the app's tsc.)

const SECRET = Deno.env.get('PUBS_UPLOAD_SECRET') ?? ''
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''

const SESSION_DAYS = 30
const PASS_SECONDS = 15 * 60
const MAX_BYTES = 100 * 1024 * 1024 // a free Worker takes request bodies up to 100 MB
const KEY = /^(pdf\/[a-z0-9-]{3,120}\.pdf|covers\/[a-z0-9-]{3,120}\.jpg)$/
const TYPE_FOR = (key: string) => (key.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg')

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })

const enc = new TextEncoder()
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
async function hmac(message: string) {
  const k = await crypto.subtle.importKey('raw', enc.encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(message)))
}
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)))
/** Constant-time string compare. */
const same = (a: string, b: string) => a.length === b.length && [...a].reduce((d, c, i) => d | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0
const b64 = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))))

async function makeSession(username: string) {
  const payload = b64(JSON.stringify({ u: username, exp: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400 }))
  return `${payload}.${await hmac(`session\n${payload}`)}`
}
async function readSession(token: string): Promise<string | null> {
  const [payload, sig] = String(token || '').split('.')
  if (!payload || !sig || !same(sig, await hmac(`session\n${payload}`))) return null
  try {
    const { u, exp } = JSON.parse(unb64(payload))
    return typeof u === 'string' && exp > Date.now() / 1000 ? u : null
  } catch {
    return null
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  if (!SECRET || !SUPABASE_URL || !SERVICE_KEY) return json({ error: 'Uploads aren’t set up yet (missing PUBS_UPLOAD_SECRET).' }, 503)

  let body
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Bad request' }, 400)
  }

  if (body.action === 'session') {
    const username = String(body.username || '').trim()
    const password = String(body.password || '')
    if (!username || !password) return json({ error: 'Enter your username and password.' }, 400)
    const r = await fetch(`${SUPABASE_URL}/rest/v1/app_users?username=eq.${encodeURIComponent(username)}&select=password_hash`, {
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
    })
    const rows = r.ok ? await r.json() : []
    const want = rows?.[0]?.password_hash
    if (!want || !same(want, await sha256(password))) return json({ error: 'Wrong username or password.' }, 401)
    return json({ token: await makeSession(username), username })
  }

  if (body.action === 'pass') {
    const user = await readSession(body.token)
    if (!user) return json({ error: 'Please confirm your password to upload.', needsSignIn: true }, 401)
    const op = body.op
    const exp = Math.floor(Date.now() / 1000) + PASS_SECONDS
    if (op === 'list') return json({ exp, sig: await hmac(`list\n\n0\n\n${exp}`), user })
    const key = String(body.key || '')
    if (!KEY.test(key)) return json({ error: 'That file name isn’t allowed.' }, 400)
    if (op === 'delete') return json({ exp, sig: await hmac(`delete\n${key}\n0\n\n${exp}`), user })
    if (op === 'put') {
      const size = Math.floor(Number(body.size))
      const type = String(body.type || '')
      if (!(size > 0 && size <= MAX_BYTES)) return json({ error: 'Files can be up to 100 MB.' }, 400)
      if (type !== TYPE_FOR(key)) return json({ error: 'Only PDFs (and their JPEG covers) can be uploaded.' }, 400)
      return json({ exp, sig: await hmac(`put\n${key}\n${size}\n${type}\n${exp}`), user })
    }
    return json({ error: 'Unknown operation' }, 400)
  }

  return json({ error: 'Unknown action' }, 400)
})
