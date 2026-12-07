import { useRef, useState } from 'react'
import { FilePlus2, Loader2, Lock, Upload, X } from 'lucide-react'
import { useAuth } from '../../lib/auth'
import { cx } from '../../lib/format'
import { MAX_PDF_BYTES, NeedsPasswordError, confirmPasswordForUploads, uploadPublicationPdf } from '../../lib/pubUpload'
import type { PublicationFile } from '../../types'

/**
 * "Add PDF": pick a PDF, name its language, upload — the cover is made from page 1. Signed-in
 * team members only; the first upload on a browser asks for the password once (30 days).
 * The PDF is in storage as soon as it's uploaded; it joins the publication when that's saved.
 */
export function AddPdf({
  title,
  defaultLanguage = 'English',
  onAdded,
  className,
}: {
  /** The publication's name (used for the file's name). */
  title: string
  defaultLanguage?: string
  onAdded: (f: PublicationFile) => void
  className?: string
}) {
  const { user } = useAuth()
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [language, setLanguage] = useState(defaultLanguage)
  const [stage, setStage] = useState<'idle' | 'reading' | 'cover' | 'pdf'>('idle')
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [askPassword, setAskPassword] = useState(false)
  const [password, setPassword] = useState('')
  const busy = stage !== 'idle'

  const reset = () => {
    setFile(null)
    setLanguage(defaultLanguage)
    setStage('idle')
    setProgress(0)
    setError(null)
    setAskPassword(false)
    setPassword('')
  }

  const upload = async () => {
    if (!file || !user) return
    setError(null)
    try {
      const f = await uploadPublicationPdf({ username: user, file, title: title.trim() || 'Publication', language, onStage: setStage, onProgress: setProgress })
      onAdded(f)
      reset()
    } catch (e) {
      setStage('idle')
      if (e instanceof NeedsPasswordError) setAskPassword(true)
      else setError(e instanceof Error ? e.message : 'Upload failed.')
    }
  }

  const confirm = async () => {
    if (!user || !password) return
    setError(null)
    try {
      await confirmPasswordForUploads(user, password)
      setAskPassword(false)
      setPassword('')
      void upload()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t confirm.')
    }
  }

  if (!user) return null

  // Nothing picked yet: the tile.
  if (!file)
    return (
      <>
        <button
          type="button"
          onClick={() => input.current?.click()}
          title="Upload a PDF (up to 100 MB) — its cover is made from page 1"
          className={cx(
            'flex aspect-[640/906] w-[104px] flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-line px-2 text-center text-xs font-semibold text-muted transition hover:border-ink/30 hover:bg-card hover:text-ink',
            className,
          )}
        >
          <FilePlus2 className="h-5 w-5" />
          Add PDF
        </button>
        <input
          ref={input}
          type="file"
          accept="application/pdf,.pdf"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            if (f.size > MAX_PDF_BYTES) return setError('PDFs can be up to 100 MB — export a smaller (web) version.')
            setFile(f)
            setError(null)
          }}
        />
        {error && <p className="w-full text-[11px] font-medium text-rmit-red">{error}</p>}
      </>
    )

  // Picked: language, upload, progress — or the one-time password.
  return (
    <div className={cx('w-full max-w-md space-y-2 rounded-lg border border-line bg-subtle p-3', className)}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink" title={file.name}>
          {file.name}
        </span>
        <span className="shrink-0 text-[11px] text-faint">{(file.size / 1048576).toFixed(1)} MB</span>
        {!busy && (
          <button type="button" onClick={reset} aria-label="Cancel" className="shrink-0 rounded p-0.5 text-faint hover:text-ink">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {askPassword ? (
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-[11px] text-muted">
            <Lock className="h-3.5 w-3.5" /> Confirm your password to upload — once per browser, for 30 days.
          </p>
          <div className="flex gap-1.5">
            <input
              type="password"
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), void confirm())}
              placeholder={`Password for ${user}`}
              aria-label="Your password"
              className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-card px-2.5 text-sm text-ink outline-none focus:border-ink/40"
            />
            <button type="button" onClick={() => void confirm()} disabled={!password} className="btn-primary shrink-0 px-3 py-1.5 text-sm disabled:opacity-40">
              Confirm
            </button>
          </div>
        </div>
      ) : busy ? (
        <div className="space-y-1">
          <p className="flex items-center gap-1.5 text-[11px] text-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {stage === 'reading' ? 'Reading the PDF and making its cover…' : stage === 'cover' ? 'Uploading the cover…' : `Uploading the PDF… ${Math.round(progress * 100)}%`}
          </p>
          <div className="h-1.5 overflow-hidden rounded-full bg-line">
            <div className="h-full rounded-full bg-rmit-red transition-[width]" style={{ width: `${stage === 'pdf' ? Math.max(4, progress * 100) : stage === 'cover' ? 4 : 2}%` }} />
          </div>
        </div>
      ) : (
        <div className="flex gap-1.5">
          <input
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            placeholder="Language — e.g. English, 中文 Chinese"
            aria-label="Language of this PDF"
            className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-card px-2.5 text-sm text-ink outline-none focus:border-ink/40"
          />
          <button type="button" onClick={() => void upload()} disabled={!language.trim()} className="btn-primary inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-sm disabled:opacity-40">
            <Upload className="h-4 w-4" /> Upload
          </button>
        </div>
      )}
      {error && <p className="text-[11px] font-medium text-rmit-red">{error}</p>}
    </div>
  )
}
