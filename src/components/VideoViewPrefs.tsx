import { useStore } from '../data/store'
import { cx } from '../lib/format'
import { VideoCategoriesEditor } from './VideoCategoriesEditor'
import { PresetList } from './VideoSpecs'
import { DEFAULT_SETTINGS } from '../constants'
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
