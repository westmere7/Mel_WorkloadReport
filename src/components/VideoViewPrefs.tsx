import { useStore } from '../data/store'
import { cx } from '../lib/format'
import { VideoCategoriesEditor } from './VideoCategoriesEditor'
import { PresetList } from './VideoSpecs'
import { DEFAULT_SETTINGS, MAX_PEEK_DELAY } from '../constants'
import { useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'
import type { VideoHubPrefs } from '../types'

/**
 * GCMC VideoView's settings — shown in the dashboard's Settings → VideoView tab AND in
 * VideoView's own Settings page (both signed-in only): video titles, the default theme
 * for visitors, and the categories.
 */
export function VideoViewPrefs() {
  const { settings, saveSettings } = useStore()
  const prefs: VideoHubPrefs = settings.videoHub ?? DEFAULT_SETTINGS.videoHub
  const set = (patch: Partial<VideoHubPrefs>) => void saveSettings({ ...settings, videoHub: { ...prefs, ...patch } })

  return (
    <div className="space-y-5">
      <Row title="Video titles" description="YouTube title: the name the video has on YouTube. Asset name: the name of the task’s asset line the video is on.">
        <Segmented
          label="Video titles"
          value={prefs.titleSource}
          options={[
            ['youtube', 'YouTube title'],
            ['asset', 'Asset name'],
          ]}
          onChange={(v) => v !== prefs.titleSource && set({ titleSource: v })}
        />
      </Row>
      <Row title="Default theme" description="What VideoView opens in for people who haven’t picked a theme themselves. Anyone can still switch it.">
        <Segmented
          label="Default theme"
          value={prefs.defaultTheme}
          options={[
            ['dark', 'Dark'],
            ['light', 'Light'],
            ['system', 'Device'],
          ]}
          onChange={(v) => v !== prefs.defaultTheme && set({ defaultTheme: v })}
        />
      </Row>
      <Row title="Thumbnail size" description="How big the videos are in VideoView’s rows and grids, on computers (phones keep theirs).">
        <Segmented
          label="Thumbnail size"
          value={prefs.thumbSize}
          options={[
            ['small', 'Small'],
            ['medium', 'Medium'],
            ['large', 'Large'],
          ]}
          onChange={(v) => v !== prefs.thumbSize && set({ thumbSize: v })}
        />
      </Row>
      <Row title="Hover preview" description="What resting the mouse on a video does (computers only — phones and tablets open the video on a tap). Pop-up: a bigger player with the video’s details. In card: a silent preview inside the card.">
        <div className="flex flex-wrap items-center gap-3">
          {prefs.hoverStyle === 'popup' && <DelayInput ms={prefs.peekDelay} onChange={(peekDelay) => peekDelay !== prefs.peekDelay && set({ peekDelay })} />}
          <Segmented
            label="Hover preview"
            value={prefs.hoverStyle}
            options={[
              ['popup', 'Pop-up'],
              ['card', 'In card'],
            ]}
            onChange={(v) => v !== prefs.hoverStyle && set({ hoverStyle: v })}
          />
        </div>
      </Row>
      <div>
        <h4 className="text-sm font-bold text-ink">Specs & categories</h4>
        <p className="mb-3 text-xs text-muted">
          What each video picks from when it’s added: the other sizes and lengths in its FA folder (not uploaded), and its categories.
        </p>
        {/* Two panels side by side (stacked when narrow): the specs (sizes + lengths) and the categories. */}
        <div className="grid grid-cols-[repeat(auto-fit,minmax(340px,1fr))] items-start gap-4">
          <div className="space-y-4 rounded-xl bg-subtle px-4 py-3">
            <div>
              <p className="text-sm font-bold text-ink">Specs</p>
              <p className="text-[11px] text-muted">Other versions a video can list — in its FA folder, not uploaded.</p>
            </div>
            <PresetList bare title="Sizes" placeholder="e.g. 4:3, 1920×1080" items={prefs.specs.sizes} onChange={(sizes) => set({ specs: { ...prefs.specs, sizes } })} />
            <PresetList bare title="Lengths" placeholder="e.g. 10s, 2 min" items={prefs.specs.lengths} onChange={(lengths) => set({ specs: { ...prefs.specs, lengths } })} />
          </div>
          <div className="rounded-xl bg-subtle px-4 py-3">
            <p className="text-sm font-bold text-ink">Categories</p>
            <p className="mb-2.5 text-[11px] text-muted">In sidebar order; renaming updates every video. New ones can be made where videos are added too.</p>
            <VideoCategoriesEditor />
          </div>
        </div>
      </div>
    </div>
  )
}

/** The pop-up's delay, typed in seconds (0–3). Small ✓ / ✕ appear once it's changed (Enter / Esc too). */
function DelayInput({ ms, onChange }: { ms: number; onChange: (ms: number) => void }) {
  const saved = String(ms / 1000)
  const [draft, setDraft] = useState(saved)
  useEffect(() => setDraft(String(ms / 1000)), [ms])
  const n = Number(draft.replace(',', '.'))
  const valid = draft.trim() !== '' && Number.isFinite(n) && n >= 0 && n * 1000 <= MAX_PEEK_DELAY
  const dirty = draft !== saved
  const save = () => {
    if (!valid) return
    const next = Math.round(n * 1000)
    setDraft(String(next / 1000))
    onChange(next)
  }
  const discard = () => setDraft(saved)
  const small = 'flex h-7 w-7 items-center justify-center rounded-md transition disabled:cursor-not-allowed disabled:opacity-40'
  return (
    <div className="flex items-center gap-2 text-sm text-muted">
      {/* Only while changed; on the left, so the box itself never moves (the controls sit at the row's right edge). */}
      {dirty && (
      <span className="flex gap-1">
        <button type="button" onClick={save} disabled={!valid} title="Save delay" aria-label="Save delay" className={cx(small, 'bg-rmit-navy text-white hover:bg-navy-700 dark:bg-navy-300 dark:hover:bg-navy-200')}>
          <Check className="h-3.5 w-3.5" strokeWidth={3} />
        </button>
        <button type="button" onClick={discard} title="Discard change" aria-label="Discard change" className={cx(small, 'bg-card text-muted shadow-soft hover:text-ink')}>
          <X className="h-3.5 w-3.5" strokeWidth={2.5} />
        </button>
      </span>
      )}
      <label htmlFor="peek-delay">Delay</label>
      <span className={cx('flex items-center rounded-lg bg-card pr-2.5 shadow-soft', dirty && !valid && 'ring-1 ring-rmit-red')}>
        <input
          id="peek-delay"
          type="number"
          inputMode="decimal"
          min={0}
          max={MAX_PEEK_DELAY / 1000}
          step={0.1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              save()
            } else if (e.key === 'Escape' && dirty) {
              e.preventDefault()
              e.stopPropagation()
              discard()
            }
          }}
          aria-label="Pop-up delay in seconds"
          title="0 to 3 seconds"
          className="h-9 w-14 rounded-lg bg-transparent pl-2.5 text-right text-sm font-semibold text-ink outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        />
        <span className="pl-1 text-sm text-faint">s</span>
      </span>
    </div>
  )
}

function Row({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-subtle px-4 py-3">
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-sm font-medium text-ink">{title}</p>
        <p className="text-xs text-muted">{description}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex items-center gap-0.5 rounded-lg bg-card p-1 shadow-soft">
      {options.map(([k, text]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          onClick={() => onChange(k)}
          className={cx('rounded-md px-3 py-1 text-sm font-semibold transition', value === k ? 'bg-rmit-navy text-white dark:bg-navy-300' : 'text-muted hover:text-ink')}
        >
          {text}
        </button>
      ))}
    </div>
  )
}
