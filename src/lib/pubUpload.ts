import { getSupabase, isSupabaseConfigured } from './supabaseClient'
import { PUBLICATIONS_URL } from './publications'
import type { PublicationFile } from '../types'

// ─────────────────────────────────────────────────────────────────────────────
// Uploading PublicationShelf's PDFs. The Cloudflare Worker (workers/publications) only takes a
// write that carries a PASS from the Supabase function `publication-upload`; the function gives
// passes to a signed-in team member — proven once with their password, which buys a 30-day
// upload token (made at sign-in, or asked for the first time someone uploads).
// Covers are made here, in the browser, from page 1 (PDF.js, loaded only when needed).
// ─────────────────────────────────────────────────────────────────────────────

export const MAX_PDF_BYTES = 100 * 1024 * 1024
const TOKEN_KEY = 'mwr.pubToken'
const TOKEN_DAYS = 29 // the function's tokens last 30 days

interface StoredToken {
  username: string
  token: string
  at: number
}

/** Thrown when the person needs to confirm their password before uploading. */
export class NeedsPasswordError extends Error {
  constructor() {
    super('Confirm your password to upload.')
    this.name = 'NeedsPasswordError'
  }
}

function storedToken(username: string): string | null {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null') as StoredToken | null
    return t && t.username === username && Date.now() - t.at < TOKEN_DAYS * 86400_000 ? t.token : null
  } catch {
    return null
  }
}
export function forgetUploadToken() {
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    /* fine */
  }
}

/** Call the gatekeeper; its error messages come back as Error, `needsSignIn` as NeedsPasswordError. */
async function call<T>(body: Record<string, unknown>): Promise<T> {
  if (!isSupabaseConfigured()) throw new Error('Uploads need the online version of the app.')
  const { data, error } = await getSupabase().functions.invoke<T>('publication-upload', { body })
  if (!error) return data as T
  let msg = error.message
  try {
    const res = (error as { context?: Response }).context
    const j = res ? await res.json() : null
    if (j?.needsSignIn) throw new NeedsPasswordError()
    if (j?.error) msg = j.error
  } catch (e) {
    if (e instanceof NeedsPasswordError) throw e
  }
  throw new Error(msg)
}

/** Prove who you are once (password) — stores a 30-day upload token for this browser. */
export async function confirmPasswordForUploads(username: string, password: string) {
  const r = await call<{ token: string }>({ action: 'session', username, password })
  try {
    localStorage.setItem(TOKEN_KEY, JSON.stringify({ username, token: r.token, at: Date.now() } satisfies StoredToken))
  } catch {
    /* without storage it's asked again next time */
  }
}

async function pass(username: string, op: 'put' | 'delete' | 'list', extra: Record<string, unknown> = {}) {
  const token = storedToken(username)
  if (!token) throw new NeedsPasswordError()
  try {
    return await call<{ exp: number; sig: string }>({ action: 'pass', token, op, ...extra })
  } catch (e) {
    if (e instanceof NeedsPasswordError) forgetUploadToken()
    throw e
  }
}

/** Upload one file to the bucket, reporting progress (0–1). */
export async function putFile(username: string, key: string, blob: Blob, type: string, onProgress?: (p: number) => void) {
  const p = await pass(username, 'put', { key, size: blob.size, type })
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', `${PUBLICATIONS_URL}/${key}`)
    xhr.setRequestHeader('Content-Type', type)
    xhr.setRequestHeader('X-Pass-Exp', String(p.exp))
    xhr.setRequestHeader('X-Pass-Sig', p.sig)
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total)
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(xhr.responseText || `Upload failed (${xhr.status})`)))
    xhr.onerror = () => reject(new Error('Upload failed — check your connection and try again.'))
    xhr.send(blob)
  })
}

/** Remove one file from the bucket. */
export async function deleteFile(username: string, key: string) {
  const p = await pass(username, 'delete', { key })
  const r = await fetch(`${PUBLICATIONS_URL}/${key}`, { method: 'DELETE', headers: { 'X-Pass-Exp': String(p.exp), 'X-Pass-Sig': p.sig } })
  if (!r.ok && r.status !== 404) throw new Error((await r.text()) || `Couldn’t delete ${key}`)
}

/** Every file in the bucket (for finding unused ones). */
export async function listFiles(username: string): Promise<{ key: string; size: number; uploaded: string }[]> {
  const p = await pass(username, 'list')
  const r = await fetch(`${PUBLICATIONS_URL}/?list`, { headers: { 'X-Pass-Exp': String(p.exp), 'X-Pass-Sig': p.sig } })
  if (!r.ok) throw new Error((await r.text()) || 'Couldn’t list the files')
  return ((await r.json()) as { files: { key: string; size: number; uploaded: string }[] }).files
}

/** Page count + a JPEG of page 1 (640px wide) — PDF.js, loaded only now. */
export async function readPdf(file: Blob): Promise<{ pages: number; cover: Blob }> {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
  try {
    const page = await doc.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: 640 / base.width })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This browser can’t draw the cover.')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport }).promise
    const cover = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Couldn’t make the cover.'))), 'image/jpeg', 0.82))
    return { pages: doc.numPages, cover }
  } finally {
    void doc.destroy()
  }
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)

/** A readable download name (letters, digits, space . _ -). */
const downloadName = (s: string) => `${s.replace(/[^A-Za-z0-9 ._-]+/g, '').replace(/\s+/g, ' ').trim() || 'Publication'}.pdf`

/**
 * Upload one PDF as a language version of `title`: reads it (pages, cover), then uploads the
 * cover and the PDF. Returns the PublicationFile to add to the publication.
 */
export async function uploadPublicationPdf(opts: {
  username: string
  file: File
  title: string
  language: string
  onStage?: (stage: 'reading' | 'cover' | 'pdf') => void
  onProgress?: (p: number) => void
}): Promise<PublicationFile> {
  const { username, file, title, language } = opts
  if (!(file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))) throw new Error('Pick a PDF file.')
  if (file.size > MAX_PDF_BYTES) throw new Error('PDFs can be up to 100 MB — export a smaller (web) version.')
  // Fail fast on the password before spending time on the PDF.
  if (!storedToken(username)) throw new NeedsPasswordError()
  opts.onStage?.('reading')
  const { pages, cover } = await readPdf(file)
  const id = crypto.randomUUID()
  const base = [slugify(title) || 'publication', slugify(language), id.slice(0, 8)].filter(Boolean).join('-')
  const pdfKey = `pdf/${base}.pdf`
  const coverKey = `covers/${base}.jpg`
  opts.onStage?.('cover')
  await putFile(username, coverKey, cover, 'image/jpeg')
  opts.onStage?.('pdf')
  await putFile(username, pdfKey, file, 'application/pdf', opts.onProgress)
  return {
    id,
    language: language.trim() || 'English',
    file: pdfKey,
    cover: coverKey,
    pages,
    bytes: file.size,
    downloadName: downloadName(`${title} ${language.replace(/[^\x20-\x7e]/g, '')}`),
    addedAt: new Date().toISOString().slice(0, 10),
  }
}
