import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  EyeOff,
  History,
  ListChecks,
  Loader2,
  Paperclip,
  Plus,
  RotateCcw,
  Sparkles,
  ToggleRight,
  Trash2,
  X,
} from 'lucide-react'
import type { AssetBreakdown, FunctionConfig, FunctionData, Half, Size, Squad, Task, TaskImage, TaskInput, AssetLine } from '../types'
import { cleanLines, lineIsEmpty, lineProblems, linesSignature, normalizeLinks, withLooseImages, newLine } from '../lib/links'
import { AssetLinesEditor } from './TaskAssetsEditors'
import {
  SIZES,
  SIZE_DESCRIPTIONS,
  SIZE_SHORT,
  SIZE_COLORS,
  FALLBACK_ITEM,
  formatDurationDays,
  functionColor,
  legacyOwnerName,
  matchByKeywords,
  withFallback,
} from '../constants'
import { useStore } from '../data/store'
import { MultiSelect } from './ui/MultiSelect'
import { Modal } from './ui/Modal'
import { TaskLogModal } from './TaskLogModal'
import { MondayWorkloadButton } from './MondayWorkloadButton'
import { ImageLightbox } from './ui/ImageLightbox'
import { addDaysISO, cx, todayISO, toMessage } from '../lib/format'
import { diffTask } from '../lib/taskLog'
import { compressToWebP } from '../lib/image'
import { deriveHalf, parseTaskCode, type ParsedCode } from '../lib/taskCode'
import { assetsTabUrl, isMondayLookupEnabled, resolvePeopleFromMonday, searchMonday, type MondayHit } from '../lib/monday'

const MAX_IMAGES = 10

interface TaskFormProps {
  initial?: Task
  submitLabel: string
  onSubmit: (input: TaskInput) => Promise<void> | void
  onCancel?: () => void
  onDelete?: () => void
  /** New-task flow: jump to the task that already uses the entered code. */
  onOpenExisting?: (task: Task) => void
  /**
   * Starred value for the NEW-task flow (controlled by the modal-header star).
   * When editing, leave undefined — the form reads the live value from the store
   * so the header's immediate toggle isn't clobbered on save.
   */
  starred?: boolean
  /** Open straight on the Assets panel (the task list's right-click "Assets"). */
  initialPanel?: 'assets'
  /** With initialPanel: 'image' adds a new asset line and opens its image picker. */
  initialAssetAction?: 'image'
  /** New-task flow: start with this name (a Task List search that found nothing). */
  initialName?: string
}

function sumBreakdown(b: AssetBreakdown): number {
  return Object.values(b).reduce((acc, v) => acc + (Number(v) || 0), 0)
}

/**
 * One function's in-form draft. All configured functions get a draft; only
 * `enabled` ones are shown as active tabs and persisted on save. Data on a
 * disabled draft is kept in state (re-enabling restores it) but stripped at
 * submit.
 */
interface FnDraft {
  enabled: boolean
  types: string[]
  /** Sparse — only touched asset types appear; zero/absent are equivalent. */
  breakdown: AssetBreakdown
  timelineOn: boolean
  startDate: string
  endDate: string
}

const emptyDraft = (): FnDraft => ({
  enabled: false,
  types: [],
  breakdown: {},
  timelineOn: false,
  startDate: '',
  endDate: '',
})

/** True when disabling this tab would discard something the user entered. */
function draftHasData(d: FnDraft): boolean {
  return d.types.length > 0 || sumBreakdown(d.breakdown) > 0 || (d.timelineOn && (!!d.startDate || !!d.endDate))
}

/**
 * Normalised per-function slices for signatures/submit: enabled drafts only,
 * zero counts dropped, timeline nulled while its toggle is off.
 */
function draftsToFunctionData(drafts: Record<string, FnDraft>): FunctionData {
  const out: FunctionData = {}
  for (const [fnName, d] of Object.entries(drafts)) {
    if (!d.enabled) continue
    const breakdown = Object.fromEntries(Object.entries(d.breakdown).filter(([, v]) => Number(v) > 0))
    out[fnName] = {
      types: d.types,
      assetBreakdown: breakdown,
      assetTotal: sumBreakdown(breakdown),
      timelineOn: d.timelineOn,
      startDate: d.timelineOn ? d.startDate || null : null,
      endDate: d.timelineOn ? d.endDate || null : null,
    }
  }
  return out
}

/** Order-independent signature of per-function slices (for the dirty check). */
function functionDataSignature(fd: FunctionData): unknown {
  return Object.entries(fd)
    .map(([fnName, e]) => ({
      fn: fnName,
      types: [...e.types].sort(),
      breakdown: Object.entries(e.assetBreakdown)
        .filter(([, v]) => Number(v) > 0)
        .map(([k, v]) => `${k}=${Number(v)}`)
        .sort(),
      timelineOn: e.timelineOn,
      startDate: e.timelineOn ? e.startDate || null : null,
      endDate: e.timelineOn ? e.endDate || null : null,
    }))
    .sort((a, b) => a.fn.localeCompare(b.fn))
}

/**
 * A legacy task (no functionData) belongs entirely to the legacy owner function
 * — its top-level fields ARE that function's slice. Used to seed the form and
 * to build the pre-edit signature so opening a legacy task isn't "dirty".
 */
function legacyFunctionData(task: Task, functions: FunctionConfig[]): FunctionData {
  return {
    [legacyOwnerName(functions)]: {
      types: task.types,
      assetBreakdown: task.assetBreakdown,
      assetTotal: sumBreakdown(task.assetBreakdown),
      timelineOn: false,
      startDate: null,
      endDate: null,
    },
  }
}

/**
 * Stable, order-independent signature of a task's editable fields, normalised
 * the same way `onSubmit` normalises them (trimmed strings, non-zero assets,
 * sorted multi-selects). Comparing two signatures tells us whether anything
 * actually changed — used to keep "Save changes" disabled until it did.
 */
/** Footer shortcut to the monday "Assets tab" — off since the task's own Assets button
 *  took that name. Flip to bring it back; the code below is kept intact. */
const SHOW_ASSETS_TAB_LINK = false

function taskSignature(f: {
  squad: string
  campaign: string
  code: string
  name: string
  types: string[]
  people: string[]
  assetBreakdown: AssetBreakdown
  startDate: string | null
  endDate: string | null
  half: Half
  size: Size
  note: string
  images: string[]
  lines: AssetLine[]
  functionData: FunctionData
  mondayUrl?: string
}): string {
  return JSON.stringify({
    squad: f.squad,
    campaign: f.campaign.trim(),
    code: f.code.trim(),
    name: f.name.trim(),
    types: [...f.types].sort(),
    people: [...f.people].sort(),
    breakdown: Object.entries(f.assetBreakdown)
      .filter(([, v]) => Number(v) > 0)
      .map(([k, v]) => `${k}=${Number(v)}`)
      .sort(),
    startDate: f.startDate || null,
    endDate: f.endDate || null,
    half: f.half,
    size: f.size,
    note: f.note.trim(),
    images: [...f.images].sort(),
    assetLines: linesSignature(f.lines),
    functions: functionDataSignature(f.functionData),
    mondayUrl: (f.mondayUrl ?? '').trim(),
  })
}

/**
 * Safely evaluate a basic arithmetic expression (+ - * / and parentheses, with
 * unary +/-). Returns null if the expression is invalid. No eval/Function.
 */
function evalMath(input: string): number | null {
  const s = input.trim()
  if (s === '') return 0
  const tokens: Array<number | string> = []
  let i = 0
  while (i < s.length) {
    const c = s[i]
    if (c === ' ') {
      i++
    } else if ('+-*/()'.includes(c)) {
      tokens.push(c)
      i++
    } else if (/[0-9.]/.test(c)) {
      let num = ''
      while (i < s.length && /[0-9.]/.test(s[i])) num += s[i++]
      const n = Number(num)
      if (!Number.isFinite(n)) return null
      tokens.push(n)
    } else {
      return null
    }
  }
  // Shunting-yard → RPN
  const prec: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2 }
  const out: Array<number | string> = []
  const ops: string[] = []
  let prev: 'num' | 'op' | 'open' | null = null
  for (const tok of tokens) {
    if (typeof tok === 'number') {
      out.push(tok)
      prev = 'num'
    } else if (tok === '(') {
      ops.push(tok)
      prev = 'open'
    } else if (tok === ')') {
      while (ops.length && ops[ops.length - 1] !== '(') out.push(ops.pop() as string)
      if (ops.pop() !== '(') return null
      prev = 'num'
    } else {
      if ((tok === '-' || tok === '+') && prev !== 'num') out.push(0) // unary
      while (ops.length && ops[ops.length - 1] !== '(' && prec[ops[ops.length - 1]] >= prec[tok])
        out.push(ops.pop() as string)
      ops.push(tok)
      prev = 'op'
    }
  }
  while (ops.length) {
    const op = ops.pop() as string
    if (op === '(') return null
    out.push(op)
  }
  // Evaluate RPN
  const st: number[] = []
  for (const tok of out) {
    if (typeof tok === 'number') {
      st.push(tok)
      continue
    }
    const b = st.pop()
    const a = st.pop()
    if (a === undefined || b === undefined) return null
    st.push(tok === '+' ? a + b : tok === '-' ? a - b : tok === '*' ? a * b : a / b)
  }
  return st.length === 1 && Number.isFinite(st[0]) ? st[0] : null
}

/** Roughly how tall the "+ Add" picker gets (input + max-h-52 list + padding),
 *  used to decide whether it still fits below the button. */
const PICKER_MAX_H = 260

/**
 * "Hide unused" switch for a function tab's Work-type / Asset-type lists. Purely a
 * view filter: it narrows the pills down to the ones this task actually uses and
 * never changes the selection, nor what the function offers in Settings.
 */
function HideUnusedSwitch({
  on,
  onToggle,
  accent,
  noun,
}: {
  on: boolean
  onToggle: () => void
  /** Function colour, so the switch matches its panel when on. */
  accent: string
  /** Plural noun for the tooltip, e.g. "work types". */
  noun: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onToggle}
      title={
        on
          ? `Showing only the ${noun} this task uses — switch off to see all of them`
          : `Show only the ${noun} this task uses`
      }
      className={cx(
        'ml-auto inline-flex shrink-0 items-center gap-1.5 text-[11px] font-semibold transition-colors',
        on ? 'text-ink' : 'text-muted hover:text-ink',
      )}
    >
      <span
        className={cx('relative h-3.5 w-6 shrink-0 rounded-full transition-colors', !on && 'bg-line')}
        style={on ? { backgroundColor: accent } : undefined}
      >
        <span
          className={cx(
            'absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white shadow transition-all',
            on ? 'left-3' : 'left-0.5',
          )}
        />
      </span>
      Hide unused
    </button>
  )
}

/**
 * Inline "+ Add" control for a function tab's Work-type / Asset-type lists. Opens
 * a small combobox to either PICK a master type this tab doesn't offer yet, or
 * CREATE a brand-new one. Both add the type to the tab (and persist to Settings —
 * new types join the master list, the type is opted into this function). Lets
 * users extend a tab without leaving the task form.
 *
 * With "Hide unused" on, the tab's own hidden types are listed too (`hiddenOnTab`,
 * in their own group): otherwise they're invisible in BOTH places at once, and a
 * user has no way to tell an asset type they can't see from one that doesn't
 * exist — they'd re-create a duplicate. Picking one just un-hides it (selects the
 * work type / focuses the asset counter); nothing is added to Settings.
 */
function AddTypeInline({
  noun,
  candidates,
  hiddenOnTab = [],
  masterAll,
  onAdd,
}: {
  /** "work type" / "asset type" — for the button + placeholder copy. */
  noun: string
  /** Master types NOT yet offered on this tab (pickable from the list). */
  candidates: string[]
  /** Types this tab already offers but "Hide unused" is currently filtering out. */
  hiddenOnTab?: string[]
  /** Every master type name (to detect an already-existing name → no "create"). */
  masterAll: string[]
  /** Add `type` to this tab; `isNew` = it isn't in the master list yet. */
  onAdd: (type: string, isNew: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  // Open upwards when there isn't room below — the asset-type Add sits near the
  // bottom of the function panel, so downwards would run off the viewport.
  const [dropUp, setDropUp] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const box = wrapRef.current?.getBoundingClientRect()
    if (box) setDropUp(window.innerHeight - box.bottom < PICKER_MAX_H && box.top > PICKER_MAX_H)
    inputRef.current?.focus()
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const close = () => {
    setOpen(false)
    setQ('')
  }
  const query = q.trim()
  const ql = query.toLowerCase()
  const filteredHidden = hiddenOnTab.filter((c) => c.toLowerCase().includes(ql))
  const filtered = candidates.filter((c) => c.toLowerCase().includes(ql))
  // Hidden-on-tab entries come first: they're the ones the user is most likely
  // hunting for (they exist here already), and Enter should land on them.
  const firstHit = filteredHidden[0] ?? filtered[0]
  const exactExists = masterAll.some((t) => t.toLowerCase() === ql)
  const canCreate = query.length > 0 && !exactExists && ql !== FALLBACK_ITEM.toLowerCase()

  return (
    <div ref={wrapRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        className="inline-flex items-center gap-1 rounded-xl border border-dashed border-line px-3 py-2 text-xs font-medium text-muted transition hover:border-navy-300 hover:text-ink"
      >
        <Plus className="h-3.5 w-3.5" />
        Add
      </button>
      {open && (
        <div
          className={cx(
            'absolute left-0 z-50 w-60 rounded-xl border border-line bg-subtle p-1.5 shadow-2xl ring-1 ring-black/10 dark:ring-white/10',
            dropUp ? 'bottom-[calc(100%+4px)]' : 'top-[calc(100%+4px)]',
          )}
        >
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={`Find or create a ${noun}…`}
            className="mb-1 w-full rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-ink outline-none placeholder:text-faint focus:border-rmit-red"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (firstHit) {
                  onAdd(firstHit, false)
                  close()
                } else if (canCreate) {
                  onAdd(query, true)
                  close()
                }
              }
            }}
          />
          <ul className="max-h-52 overflow-y-auto">
            {filteredHidden.length > 0 && (
              <li className="px-2.5 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-wide text-faint">
                Hidden on this tab
              </li>
            )}
            {filteredHidden.map((c) => (
              <li key={`hidden-${c}`}>
                <button
                  type="button"
                  onClick={() => {
                    onAdd(c, false)
                    close()
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-ink transition hover:bg-card"
                >
                  <EyeOff className="h-3 w-3 shrink-0 text-faint" />
                  {c}
                </button>
              </li>
            ))}
            {filteredHidden.length > 0 && filtered.length > 0 && (
              <li className="mx-2.5 my-1 border-t border-line" aria-hidden />
            )}
            {filtered.map((c) => (
              <li key={c}>
                <button
                  type="button"
                  onClick={() => {
                    onAdd(c, false)
                    close()
                  }}
                  className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs text-ink transition hover:bg-card"
                >
                  {c}
                </button>
              </li>
            ))}
            {canCreate && (
              <li>
                <button
                  type="button"
                  onClick={() => {
                    onAdd(query, true)
                    close()
                  }}
                  className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-accent-green transition hover:bg-card"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                  Create “{query}”
                </button>
              </li>
            )}
            {firstHit === undefined && !canCreate && (
              <li className="px-2.5 py-1.5 text-xs text-faint">
                {query && exactExists ? 'Already on this tab.' : `No other ${noun}s.`}
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
}

/**
 * A count input that accepts basic math (e.g. "3+2") — evaluated on blur/Enter —
 * and responds to the mouse wheel on hover (no focus needed) to bump the value
 * up/down. The wheel listener is non-passive so the page doesn't scroll.
 */
function AssetInput({
  label,
  value,
  onChange,
  accent,
  focusOnMount,
  onSettle,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  /** Active (count > 0) outline colour — the function's colour. */
  accent?: string
  /** Take focus as soon as this renders — used for a just-added asset type. */
  focusOnMount?: boolean
  /** Fired after a blur commits, with the value that was committed. */
  onSettle?: (value: number) => void
}) {
  const boxRef = useRef<HTMLLabelElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState<string | null>(null) // null → show the committed value
  const stateRef = useRef({ value, onChange })
  stateRef.current = { value, onChange }

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const { value: v, onChange: cb } = stateRef.current
      cb(Math.max(0, v + (e.deltaY < 0 ? 1 : -1)))
      setDraft(null)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  useEffect(() => {
    if (focusOnMount) inputRef.current?.focus() // onFocus selects, so typing replaces the 0
  }, [focusOnMount])

  /** Applies the in-progress draft and returns the value now in effect. */
  const commit = (): number => {
    if (draft === null) return value
    const result = evalMath(draft)
    const next = result !== null ? Math.max(0, Math.round(result)) : value
    if (result !== null) onChange(next)
    setDraft(null) // revert to the committed value (discards an invalid expression)
    return next
  }

  // Stepper / wheel bump: adjust the committed value and drop any in-progress draft.
  const bump = (delta: number) => {
    onChange(Math.max(0, value + delta))
    setDraft(null)
  }

  const active = value > 0
  // While typing a math expression, hide the label and widen the field so the
  // whole expression is visible; the label returns once it's calculated/blurred.
  // (Scroll-to-bump clears the draft, so the label stays put while scrolling.)
  const editingMath = draft !== null && /[-+*/()]/.test(draft)
  return (
    <label
      ref={boxRef}
      title={label}
      className={cx(
        'flex cursor-text items-center gap-2 rounded-xl border px-3 py-2 transition focus-within:ring-2 focus-within:ring-brand-100 dark:focus-within:ring-brand-500/25',
        // Selected = thick function-colour outline + faint tint; inactive = thin line border.
        active
          ? accent
            ? 'border-2 text-ink'
            : 'border-navy-300 bg-navy-100/60 text-navy-700 dark:bg-navy-300 dark:text-white'
          : 'border-line bg-subtle text-muted hover:text-ink dark:bg-card dark:hover:border-navy-300',
      )}
      style={active && accent ? { borderColor: accent, backgroundColor: `${accent}1a` } : undefined}
    >
      {!editingMath && <span className="min-w-0 flex-1 truncate text-xs font-medium">{label}</span>}
      <input
        ref={inputRef}
        type="text"
        title="Type a number or basic math, e.g. 3+2"
        className={cx(
          'border-0 bg-transparent p-0 text-sm font-bold text-inherit outline-none focus:outline-none',
          editingMath ? 'w-24 text-left' : 'w-11 shrink-0 text-right',
        )}
        value={draft ?? String(value)}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => onSettle?.(commit())}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          }
        }}
      />
      {/* Stepper — quick ±1 without focusing the field (mouse-wheel on hover also works). */}
      <span className="-mr-1 flex shrink-0 flex-col">
        <button
          type="button"
          tabIndex={-1}
          title={`Increase ${label}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => bump(1)}
          className="flex h-3.5 w-4 cursor-pointer items-center justify-center rounded opacity-50 transition hover:opacity-100"
        >
          <ChevronUp className="h-3 w-3" strokeWidth={3} />
        </button>
        <button
          type="button"
          tabIndex={-1}
          disabled={value <= 0}
          title={`Decrease ${label}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => bump(-1)}
          className="flex h-3.5 w-4 cursor-pointer items-center justify-center rounded opacity-50 transition hover:opacity-100 disabled:opacity-20"
        >
          <ChevronDown className="h-3 w-3" strokeWidth={3} />
        </button>
      </span>
    </label>
  )
}

/** Pick black or white text for a coloured background, by perceived luminance. */
function readableOn(hex: string): string {
  const c = hex.replace('#', '')
  const r = parseInt(c.slice(0, 2), 16)
  const g = parseInt(c.slice(2, 4), 16)
  const b = parseInt(c.slice(4, 6), 16)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.6 ? '#1c1c28' : '#ffffff'
}

/**
 * Split a leading "[code] name" ONLY when the bracket holds a code we recognise
 * (a real task-code date format, per `parseTaskCode`). Misc bracket prefixes
 * like "[2026 H2 BPX VE] Trades Fleet Car Wrap" aren't codes — the whole string
 * (bracket included) stays as the name.
 */
function splitPastedName(value: string): { code?: string; name: string } {
  const m = value.match(/^\s*\[([^\]]+)\]\s*(.*)$/)
  if (m && parseTaskCode(m[1].trim()).valid) return { code: m[1].trim(), name: m[2] }
  return { name: value }
}

/** "12 Mar 26 → 20 Jun 26" style range for a monday result row. */
function fmtMondayRange(start: string | null, end: string | null): string {
  const fmt = (iso: string | null) => {
    if (!iso) return '—'
    const [y, m, d] = iso.split('-').map(Number)
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
    return `${d} ${months[(m ?? 1) - 1]} ${String(y).slice(2)}`
  }
  return `${fmt(start)} → ${fmt(end)}`
}

/**
 * Combined identity field — one box for the task code + name (replaces the old
 * two-box row). The code shows as a colour-coded chip on the left (green valid /
 * amber legacy / red error), the rest is the name. Type or paste "[26.0716.A]
 * Name" and the leading bracket lifts into the chip; × clears it; clicking the
 * chip re-opens it for editing.
 *
 * When monday lookup is enabled, an "auto-fill" button sits inline on the right.
 * Clicking it searches monday for whatever is in the field (code + name) and
 * drops the matches (name · code · timeline · size, plus loading/not-found)
 * right under the box; picking one fills the task via `onPick`.
 */
function CodeNameField({
  code,
  name,
  parsed,
  codeError,
  filledIdentity,
  applyIdentity,
  setCode,
  setName,
  mondayEnabled,
  mondayBoardIds,
  resolvePeople,
  onPick,
  searchOnOpen = false,
}: {
  code: string
  name: string
  parsed: ParsedCode
  codeError: string | null
  /** Live status: true when the task has a name → green label dot (else red). */
  filledIdentity: boolean
  /** Lift a raw "[code] name" string into code + name (the form's onNameChange). */
  applyIdentity: (raw: string) => void
  setCode: (v: string) => void
  setName: (v: string) => void
  mondayEnabled: boolean
  /** monday board ids to search (from Settings). */
  mondayBoardIds: string[]
  /** Resolve a hit's monday assignees → app people names (for the result row). */
  resolvePeople: (hit: MondayHit) => string[]
  onPick: (hit: MondayHit) => void
  /** A NEW task opened with a name (Task List search → Enter): look it up on monday.com first. */
  searchOnOpen?: boolean
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState(false)
  const hasCode = code.trim().length > 0

  // Nudge the user to start here: focus the name field on mount when it's empty
  // (a fresh task). Existing tasks open already filled, so focus isn't stolen.
  // A short timeout lets the modal's open transition settle before we grab focus.
  useEffect(() => {
    if (code || name.trim()) return
    const t = setTimeout(() => inputRef.current?.focus(), 60)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // monday auto-fill dropdown state.
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [bgSearching, setBgSearching] = useState(false)
  const [perfectMatchHit, setPerfectMatchHit] = useState<MondayHit | null>(null)
  const [hits, setHits] = useState<MondayHit[] | null>(null)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [autoFillEnabled, setAutoFillEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('gcmc_monday_autofill_toggle') !== 'false'
    } catch {
      return true
    }
  })

  const toggleAutoFill = () => {
    setAutoFillEnabled((prev) => {
      const next = !prev
      try {
        localStorage.setItem('gcmc_monday_autofill_toggle', String(next))
      } catch {
        // ignore
      }
      return next
    })
  }

  const query = [name.trim(), code.trim()].filter(Boolean).join(' ')
  const initialQueryRef = useRef<string>(query.toLowerCase().trim())
  // An existing task opens "already looked up" (no surprise search); a new one opened with a name searches.
  const autoFilledQueryRef = useRef<string | null>(searchOnOpen ? null : initialQueryRef.current || null)

  const doAutoFill = (hit: MondayHit) => {
    autoFilledQueryRef.current = query.toLowerCase().trim()
    onPick(hit)
    setPerfectMatchHit(null)
    setBgSearching(false)
    setOpen(false)
  }

  const runSearch = async () => {
    setOpen(true)
    setSearchError(null)
    setHits(null)
    setLoading(true)
    try {
      setHits(await searchMonday(query, mondayBoardIds))
    } catch (e) {
      setSearchError(toMessage(e))
    } finally {
      setLoading(false)
    }
  }

  // Opened with a name from a search: show monday.com's matches straight away (pick one to fill the task).
  useEffect(() => {
    if (!searchOnOpen || !mondayEnabled || codeError || query.trim().length < 3) return
    void runSearch()
    inputRef.current?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 500ms debounced background search whenever query input changes
  useEffect(() => {
    const cleanQuery = query.toLowerCase().trim()

    // Reset auto-filled ref if input is emptied (e.g. via Reset button or clearing input)
    if (!cleanQuery) {
      autoFilledQueryRef.current = null
      setPerfectMatchHit(null)
      setBgSearching(false)
      return
    }

    // Reset auto-filled ref if text changes to a different query
    if (autoFilledQueryRef.current && autoFilledQueryRef.current !== cleanQuery) {
      autoFilledQueryRef.current = null
    }

    // Stop searching if disabled, code has error (e.g. duplicate code), query is too short, or auto-fill was ALREADY performed
    if (!mondayEnabled || codeError || cleanQuery.length < 3 || autoFilledQueryRef.current === cleanQuery) {
      setPerfectMatchHit(null)
      setBgSearching(false)
      return
    }

    setBgSearching(true)
    setPerfectMatchHit(null)

    const timer = setTimeout(async () => {
      try {
        const results = await searchMonday(query, mondayBoardIds)
        setHits(results)

        // Only show "Found" when ONLY ONE result is returned AND it's a perfect match
        if (results.length === 1) {
          const singleHit = results[0]
          const hCode = (singleHit.code || '').toLowerCase().trim()
          const hName = (singleHit.name || '').toLowerCase().trim()
          const qCode = (code || '').toLowerCase().trim()
          const qName = (name || '').toLowerCase().trim()

          const isCodeMatch = Boolean(qCode && (hCode === qCode || hName.includes(qCode)))
          const isNameMatch = Boolean(qName && (hName === qName || cleanQuery === hName))
          const isFullMatch = cleanQuery === `${hCode} ${hName}`.trim() || cleanQuery === hName

          if (isCodeMatch || isNameMatch || isFullMatch) {
            if (autoFillEnabled) {
              autoFilledQueryRef.current = cleanQuery
              onPick(singleHit)
              setPerfectMatchHit(null)
              setOpen(false)
            } else {
              setPerfectMatchHit(singleHit)
            }
          }
        }
      } catch {
        // Silently ignore background search errors
      } finally {
        setBgSearching(false)
      }
    }, 500)

    return () => clearTimeout(timer)
  }, [query, mondayEnabled, mondayBoardIds, code, name, codeError, autoFillEnabled, onPick])

  const handleButtonClick = () => {
    if (loading || bgSearching || codeError) return
    if (!query) {
      toggleAutoFill()
    } else if (perfectMatchHit) {
      doAutoFill(perfectMatchHit)
    } else if (hits !== null) {
      setOpen((o) => !o)
    } else {
      runSearch()
    }
  }

  // Close the dropdown on outside click / Escape.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const chipCls = codeError
    ? 'bg-rmit-red/10 text-rmit-red border-rmit-red/40'
    : parsed.legacy
      ? 'bg-amber-100 text-amber-700 border-amber-300 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
      : 'bg-accent-green/10 text-accent-green border-accent-green/40'
  const chipTitle = codeError
    ? codeError
    : parsed.valid && parsed.iso
      ? `${parsed.legacy ? 'Legacy format · ' : ''}Booked ${parsed.iso}`
      : undefined

  // Re-open the chip as editable "[code] name" text at the front of the field.
  const editCode = () => {
    const raw = `[${code}] ${name}`.trimEnd()
    const codeLen = code.length
    setEditing(true)
    setCode('')
    setName(raw)
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (el) {
        el.focus()
        el.setSelectionRange(1, 1 + codeLen) // select the code inside the brackets
      }
    })
  }

  const commitEdit = () => {
    if (!editing) return
    applyIdentity(inputRef.current?.value ?? name)
    setEditing(false)
  }

  return (
    // data-help: anchor for the Help-page screenshot of the name + auto-fill row.
    <div data-help="task-identity">
      <label className={cx('label', filledIdentity && 'is-filled')}>Task code &amp; name</label>
      <div ref={wrapRef} className="relative">
        <div
          className={cx(
            'flex h-16 items-center gap-2 rounded-xl bg-card px-3.5 transition',
            'focus-within:border-rmit-red focus-within:ring-2 focus-within:ring-brand-100 dark:focus-within:ring-brand-500/25',
            // Empty → a thicker neutral outline draws the eye here first; reverts to
            // the normal thin line the moment a code or name is entered.
            !hasCode && !name.trim() ? 'border-2 border-navy-300' : 'border border-line',
          )}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) inputRef.current?.focus()
          }}
        >
          {hasCode && !editing && (
            <span
              className={cx(
                'inline-flex shrink-0 items-center gap-1 rounded-lg border py-1 pl-2 pr-1 font-mono text-lg font-semibold',
                chipCls,
              )}
              title={chipTitle}
            >
              <button type="button" onClick={editCode} className="max-w-[11rem] truncate outline-none" title="Edit code">
                {code}
              </button>
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setCode('')}
                className="rounded p-0.5 opacity-70 transition hover:opacity-100"
                aria-label="Remove code"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
          <input
            ref={inputRef}
            className="h-full min-w-0 flex-1 bg-transparent text-xl font-semibold text-ink outline-none placeholder:font-normal placeholder:text-faint"
            placeholder={hasCode ? 'Task name' : 'Task name — or paste “[26.0716.A] Name”'}
            value={name}
            onChange={(e) => (editing ? setName(e.target.value) : applyIdentity(e.target.value))}
            onBlur={commitEdit}
            onKeyDown={(e) => {
              if (editing && e.key === 'Enter') {
                e.preventDefault()
                commitEdit()
              } else if (!editing && hasCode && e.key === 'Backspace') {
                const el = e.currentTarget
                if (el.selectionStart === 0 && el.selectionEnd === 0) {
                  e.preventDefault()
                  editCode()
                }
              }
            }}
          />
          {(name || code) && (
            <button
              type="button"
              tabIndex={-1}
              onClick={() => {
                setName('')
                setCode('')
                setEditing(false)
                setPerfectMatchHit(null)
                inputRef.current?.focus()
              }}
              title="Clear name and code"
              aria-label="Clear task name"
              className="shrink-0 rounded p-1 text-faint transition hover:text-rmit-red"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          {mondayEnabled && (
            <button
              type="button"
              onClick={handleButtonClick}
              disabled={loading || bgSearching}
              title={
                !query
                  ? `Auto-fill is ${autoFillEnabled ? 'ON' : 'OFF'} — click to toggle`
                  : bgSearching
                    ? 'Searching monday.com in background…'
                    : perfectMatchHit
                      ? '1 perfect match found! Click to auto-fill'
                      : hits && hits.length > 1
                        ? `Found ${hits.length} matching tasks — click to choose`
                        : hits && hits.length === 0
                          ? 'No matching tasks found on monday.com'
                          : 'Search monday.com for this task'
              }
              className={cx(
                'relative inline-flex h-11 shrink-0 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition-all',
                !query
                  ? 'border border-line bg-card text-ink hover:bg-subtle'
                  : bgSearching
                    ? 'border border-line bg-subtle text-ink dark:text-white cursor-wait opacity-80'
                    : perfectMatchHit
                      ? 'border-2 border-accent-green bg-accent-green/10 text-accent-green dark:bg-accent-green/20 shadow-sm'
                      : hits && hits.length > 1
                        ? 'border border-amber-500/60 bg-amber-50 text-amber-900 dark:border-amber-400/60 dark:bg-amber-500/20 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-500/30 font-semibold'
                        : hits && hits.length === 0
                          ? 'border border-rmit-red/30 bg-rmit-red/10 text-rmit-red dark:border-rmit-red/40 dark:bg-rmit-red/20 dark:text-brand-300 opacity-80 hover:opacity-100'
                          : 'border border-line bg-card text-ink hover:bg-subtle',
              )}
            >
              {/* Light beam sweeping through the button body when searching */}
              {query && bgSearching && (
                <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
                  <span className="animate-light-sweep absolute inset-y-0 -left-1/2 w-24 bg-gradient-to-r from-transparent via-white/80 to-transparent dark:via-white/45" />
                </span>
              )}

              {loading || bgSearching ? (
                <Loader2 className="h-5 w-5 shrink-0 animate-spin" />
              ) : (
                <img
                  src="/monday.svg"
                  alt=""
                  className={cx(
                    'h-5 w-5 shrink-0 transition-all duration-200',
                    !query && !autoFillEnabled ? 'opacity-60' : 'opacity-100',
                  )}
                />
              )}

              {!query ? (
                <span
                  className={cx(
                    'flex items-center gap-1.5 transition-opacity duration-200',
                    !autoFillEnabled ? 'opacity-60' : 'opacity-100',
                  )}
                >
                  <span className="text-muted">auto-fill</span>
                  <span
                    className={cx(
                      'relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors',
                      autoFillEnabled ? 'bg-rmit-navy dark:bg-navy-300' : 'bg-line',
                    )}
                  >
                    <span
                      className={cx(
                        'inline-block h-3 w-3 transform rounded-full shadow transition-transform',
                        autoFillEnabled
                          ? 'translate-x-3.5 bg-white dark:bg-navy-950'
                          : 'translate-x-0.5 bg-card dark:bg-navy-600',
                      )}
                    />
                  </span>
                </span>
              ) : bgSearching ? (
                <span>
                  Searching<span className="inline-flex"><span className="dot-1">.</span><span className="dot-2">.</span><span className="dot-3">.</span></span>
                </span>
              ) : perfectMatchHit ? (
                <span>Auto-fill</span>
              ) : hits && hits.length > 1 ? (
                <span>Select match ({hits.length})</span>
              ) : hits && hits.length === 0 ? (
                <span>No match</span>
              ) : (
                <span>auto-fill</span>
              )}
            </button>
          )}
        </div>

        {open && (
          // Elevated onto `bg-subtle` (lighter than the modal's `bg-card`) with a
          // strong shadow + ring so the results clearly float above the panel
          // instead of blending into it.
          <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-xl border border-line bg-subtle p-1.5 shadow-2xl ring-1 ring-black/10 dark:ring-white/10">
            {loading ? (
              <p className="flex items-center gap-2 px-2 py-3 text-xs text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching monday…
              </p>
            ) : searchError ? (
              <p className="px-2 py-3 text-xs text-rmit-red">{searchError}</p>
            ) : hits && hits.length === 0 ? (
              <p className="px-2 py-3 text-xs text-muted">No matches on the board for “{query}”.</p>
            ) : hits ? (
              <ul className="flex max-h-[300px] flex-col gap-0.5 overflow-y-auto">
                {hits.map((h) => {
                  const ppl = resolvePeople(h)
                  return (
                    <li key={h.id}>
                      <button
                        type="button"
                        onClick={() => {
                          doAutoFill(h)
                        }}
                        className="flex w-full flex-col items-start gap-0.5 rounded-lg px-2 py-1.5 text-left transition hover:bg-card"
                      >
                        <span className="line-clamp-1 text-sm font-semibold text-ink">{h.name || 'Untitled item'}</span>
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted">
                          {/* code only when present (no "no code" placeholder) */}
                          {h.code && <span className="font-mono text-ink">{h.code}</span>}
                          <span>{fmtMondayRange(h.startDate, h.endDate)}</span>
                          {ppl.length > 0 && <span className="text-ink">{ppl.join(', ')}</span>}
                          {h.size && (
                            <span className="rounded bg-card px-1.5 py-px font-semibold text-ink ring-1 ring-line">{h.size}</span>
                          )}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </div>
        )}
      </div>

      {codeError ? (
        <p className="mt-1.5 text-xs font-medium text-rmit-red">{codeError}</p>
      ) : parsed.valid && parsed.iso ? (
        <p className="mt-1.5 text-xs text-accent-green">
          {parsed.legacy ? 'Legacy format · ' : ''}Booked {parsed.iso}
        </p>
      ) : (
        <p className="mt-1.5 text-xs text-faint">
          Optional code goes in [brackets] at the front; the rest is the task name.
          {mondayEnabled && ' Type a name, then use auto-fill to pull details from a matching monday.com task.'}
        </p>
      )}
    </div>
  )
}

/** A titled group of form fields, with a divider above (except the first). Can
 *  show an inline action beside the title and be made collapsible. Pass
 *  `divider={false}` to keep the top spacing but drop the separator line. */
function Section({
  title,
  first,
  divider = true,
  action,
  collapsible = false,
  defaultOpen = true,
  dotFilled,
  className,
  children,
}: {
  title?: string
  first?: boolean
  divider?: boolean
  action?: ReactNode
  collapsible?: boolean
  defaultOpen?: boolean
  /** When set, show a live status dot before the title (green = filled, red = empty). */
  dotFilled?: boolean
  /** Extra classes on the <section> (e.g. grid placement in the two-column layout). */
  className?: string
  children: ReactNode
}) {
  const dot =
    dotFilled !== undefined ? (
      <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', dotFilled ? 'bg-accent-green' : 'bg-rmit-red')} />
    ) : null
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className={cx('space-y-4', !first && (divider ? 'border-t border-line pt-5' : 'pt-5'), className)}>
      {(title || action) && (
        <div className="flex items-center gap-2.5">
          {collapsible && title ? (
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              className="-my-1 flex items-center gap-1.5 py-1 text-sm font-bold text-ink"
            >
              {title}
              <ChevronDown
                className={cx('h-4 w-4 text-muted transition-transform', !open && '-rotate-90')}
              />
            </button>
          ) : (
            title && (
              <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">
                {dot}
                {title}
              </h3>
            )
          )}
          {action}
        </div>
      )}
      {(!collapsible || open) && children}
    </section>
  )
}

export function TaskForm({ initial, submitLabel, onSubmit, onCancel, onDelete, onOpenExisting, starred: starredProp, initialPanel, initialAssetAction, initialName }: TaskFormProps) {
  const { settings, tasks, supportsImages, uploadImage, deleteImage, saveSettings, updateTask } = useStore()
  // What this form compares against: the task as opened, or as last saved from the
  // Assets panel (which commits on its own — see saveAssets).
  const [baseline, setBaseline] = useState<Task | undefined>(initial)

  // Editable lists always include the reserved "Others" fallback as an option.
  // (Work/asset type options are per-function — computed on each tab below.)
  const squadOptions = withFallback(settings.squads)
  const campaignOptions = withFallback(settings.campaigns)
  const peopleOptions = withFallback(settings.people)

  // New tasks start UNSELECTED (empty) so the placeholder shows and the red dot is
  // meaningful — the dot turns green once a value is chosen (live status).
  const [squad, setSquad] = useState<Squad>(initial?.squad ?? '')
  const [campaign, setCampaign] = useState<string>(initial?.campaign ?? '')
  // Keyword auto-select stops once the user picks a squad/campaign by hand. Editing
  // an existing task starts "touched" so a name match never overrides the saved value.
  const [squadTouched, setSquadTouched] = useState(Boolean(initial))
  const [campaignTouched, setCampaignTouched] = useState(Boolean(initial))
  const [code, setCode] = useState(initial?.code ?? '')
  const [name, setName] = useState(initial?.name ?? initialName ?? '')
  const [people, setPeople] = useState<string[]>(initial?.people ?? [])
  const [mondayUrl, setMondayUrl] = useState<string>(initial?.mondayUrl ?? '')
  // Starred value written on save. New tasks: the controlled `starredProp` from
  // the modal header. Editing: the LIVE store value (the header star persists on
  // click, so this just prevents Save from clobbering it).
  const liveStarred = initial
    ? (tasks.find((t) => t.id === initial.id)?.starred ?? initial.starred ?? false)
    : (starredProp ?? false)

  // Auto-select squad/campaign from the task name via the keyword maps set in
  // Settings — until the user picks one by hand (no match → leave as-is).
  useEffect(() => {
    if (squadTouched) return
    const m = matchByKeywords(name, settings.squadKeywords, settings.squads)
    if (m && m !== squad) setSquad(m as Squad)
  }, [name, squadTouched, settings.squadKeywords, settings.squads, squad])
  useEffect(() => {
    if (campaignTouched) return
    const m = matchByKeywords(name, settings.campaignKeywords, settings.campaigns)
    if (m && m !== campaign) setCampaign(m)
  }, [name, campaignTouched, settings.campaignKeywords, settings.campaigns, campaign])

  // ── GCMC function tabs ─────────────────────────────────────────
  // Configured functions + any orphan keys still on the task, so a slice whose
  // function config disappeared is never silently hidden or dropped.
  const functionConfigs = useMemo<FunctionConfig[]>(() => {
    const known = new Set(settings.functions.map((f) => f.name))
    const orphans = Object.keys(initial?.functionData ?? {}).filter((n) => !known.has(n))
    return [
      ...settings.functions,
      ...orphans.map((n) => ({ name: n, color: 'plum', workTypes: [], assetTypes: [] })),
    ]
  }, [settings.functions, initial])

  // Per-function drafts. Editing seeds from the task's slices; a LEGACY task
  // (no functionData) opens with only the legacy owner tab enabled, seeded from
  // its top-level fields — it upgrades to per-function form when saved.
  const [fnDrafts, setFnDrafts] = useState<Record<string, FnDraft>>(() => {
    const seed = initial ? (initial.functionData ?? legacyFunctionData(initial, settings.functions)) : null
    const drafts: Record<string, FnDraft> = {}
    for (const n of new Set([...settings.functions.map((f) => f.name), ...Object.keys(seed ?? {})])) {
      const e = seed?.[n]
      drafts[n] = e
        ? {
            enabled: true,
            types: [...e.types],
            breakdown: { ...e.assetBreakdown },
            timelineOn: e.timelineOn,
            startDate: e.startDate ?? '',
            endDate: e.endDate ?? '',
          }
        : emptyDraft()
    }
    return drafts
  })
  // The selected tab. Only ever an ENABLED function (or '' when none are on) —
  // disabled tabs can't be selected, and the body only renders for this one.
  const [activeFn, setActiveFn] = useState<string>(() => {
    const seed = initial ? (initial.functionData ?? legacyFunctionData(initial, settings.functions)) : null
    if (!seed) return settings.functions[0]?.name ?? '' // new task: view the first tab (shows its "turn on" prompt)
    return settings.functions.find((f) => seed[f.name])?.name ?? Object.keys(seed)[0] ?? ''
  })
  // Tab whose disable needs confirming because the save would drop its values.
  const [pendingDisable, setPendingDisable] = useState<string | null>(null)
  // Function just switched ON — its panel plays a one-shot reveal, then this clears
  // so re-selecting the tab later doesn't replay it.
  const [justEnabledFn, setJustEnabledFn] = useState<string | null>(null)
  useEffect(() => {
    if (!justEnabledFn) return
    // Must outlast the sweep (1000ms) so it never unmounts mid-pass.
    const t = setTimeout(() => setJustEnabledFn(null), 1200)
    return () => clearTimeout(t)
  }, [justEnabledFn])

  // Auto-enable a function tab when a PIC is ADDED that matches its configured
  // people list. Keyed off newly-added people only (diffed against the previous
  // set) — so it never re-enables on open or fights a tab the user turned off.
  // The ref seeds from the task's saved people, so simply opening a task with
  // matching PICs is a no-op; only a fresh selection triggers it.
  const prevPeopleRef = useRef<string[]>(initial?.people ?? [])
  useEffect(() => {
    const prev = prevPeopleRef.current
    const added = people.filter((p) => !prev.includes(p))
    prevPeopleRef.current = people
    if (added.length === 0) return
    const toEnable = settings.functions.filter(
      (f) => f.people?.some((p) => added.includes(p)) && !fnDrafts[f.name]?.enabled,
    )
    if (toEnable.length === 0) return
    setFnDrafts((cur) => {
      const next = { ...cur }
      for (const f of toEnable) next[f.name] = { ...(next[f.name] ?? emptyDraft()), enabled: true }
      return next
    })
    setActiveFn(toEnable[0].name)
  }, [people, settings.functions, fnDrafts])

  // Keep activeFn pointing at a function that still EXISTS (a rename/removal in
  // Settings can orphan it). A disabled-but-existing tab stays selected on purpose
  // — viewing an off tab shows its "turn the switch on" prompt so the panel is
  // never empty. Prefer an enabled tab as the fallback, else just the first.
  useEffect(() => {
    if (functionConfigs.some((f) => f.name === activeFn)) return
    const firstEnabled = functionConfigs.find((f) => fnDrafts[f.name]?.enabled)?.name
    setActiveFn(firstEnabled ?? functionConfigs[0]?.name ?? '')
  }, [fnDrafts, activeFn, functionConfigs])

  // Tabs share the row (flex), so each name slot's width is dynamic. Measure how
  // far a clipped name must scroll to reveal its tail and stash it as a CSS var
  // the hover rule uses (`--marquee-shift`). Re-measured on any layout change.
  const tabStripRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const strip = tabStripRef.current
    if (!strip) return
    const measure = () => {
      strip.querySelectorAll<HTMLElement>('.tab-marquee').forEach((el) => {
        const inner = el.firstElementChild as HTMLElement | null
        if (!inner) return
        const shift = Math.min(0, el.clientWidth - inner.scrollWidth)
        el.style.setProperty('--marquee-shift', `${shift}px`)
        // Duration scales with the scroll distance → constant speed (~34px/s over
        // the ~76% of the cycle that actually moves), floored so short names still
        // read calmly. Full back-and-forth is 2× this (CSS `alternate`).
        el.style.setProperty('--marquee-dur', `${Math.max(2.5, Math.abs(shift) / 26)}s`)
        // Only fade + scroll a name that genuinely overflows its (content-sized) slot.
        el.classList.toggle('is-clipped', inner.scrollWidth > el.clientWidth + 1)
      })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(strip)
    ro.observe(document.documentElement)
    return () => ro.disconnect()
  }, [activeFn, functionConfigs, fnDrafts])

  const patchDraft = (fnName: string, p: Partial<FnDraft>) =>
    setFnDrafts((prev) => ({ ...prev, [fnName]: { ...(prev[fnName] ?? emptyDraft()), ...p } }))

  // Turn a function off. The selection stays put — if this was the active tab it
  // keeps riding the panel and shows the "turn the switch on" prompt rather than
  // vanishing, so the right side never goes empty.
  const disableFn = (fnName: string) => {
    patchDraft(fnName, { enabled: false })
  }

  const requestToggleFn = (fnName: string) => {
    const d = fnDrafts[fnName] ?? emptyDraft()
    if (!d.enabled) {
      patchDraft(fnName, { enabled: true })
      setActiveFn(fnName) // enabling selects it so its body shows
      setJustEnabledFn(fnName) // plays the panel's sweep + stagger reveal
    } else if (draftHasData(d)) {
      setPendingDisable(fnName) // has values — confirm before hiding them
    } else {
      disableFn(fnName)
    }
  }

  // Combined roll-up across enabled tabs — this is what the dashboard reads, so
  // it's also what the top-level task fields store (charts stay unchanged).
  const combined = useMemo(() => {
    const types: string[] = []
    const breakdown: AssetBreakdown = {}
    for (const d of Object.values(fnDrafts)) {
      if (!d.enabled) continue
      for (const t of d.types) if (!types.includes(t)) types.push(t)
      for (const [k, v] of Object.entries(d.breakdown)) {
        const num = Number(v) || 0
        if (num > 0) breakdown[k] = (breakdown[k] ?? 0) + num
      }
    }
    return { types, breakdown }
  }, [fnDrafts])
  const enabledCount = useMemo(() => Object.values(fnDrafts).filter((d) => d.enabled).length, [fnDrafts])
  const [startDate, setStartDate] = useState<string>(initial?.startDate ?? '')
  const [startDateTouched, setStartDateTouched] = useState(Boolean(initial?.startDate))
  const [endDate, setEndDate] = useState<string>(initial?.endDate ?? '')
  const [endDateTouched, setEndDateTouched] = useState(Boolean(initial?.endDate))
  const [half, setHalf] = useState<Half>(initial?.half ?? 'H1')
  const [halfTouched, setHalfTouched] = useState(Boolean(initial))
  const [size, setSize] = useState<Size>(initial?.size ?? 'M')
  const [note, setNote] = useState(initial?.note ?? '')
  const [images, setImages] = useState<TaskImage[]>(initial?.images ?? [])
  const [uploading, setUploading] = useState(0)
  const [imgError, setImgError] = useState<string | null>(null)
  // Asset lines — name, FA link, demo images / videos per deliverable (see lib/links).
  // Images a task already had on no line show up as one "Demo images" line.
  // "Add image" (right-click menu) starts with a fresh asset line whose file picker opens.
  const [autoPickLineId] = useState<string | null>(() => (initialPanel === 'assets' && initialAssetAction === 'image' ? crypto.randomUUID() : null))
  const [lines, setLines] = useState<AssetLine[]>(() => {
    const ls = withLooseImages(normalizeLinks(initial?.links).lines, initial?.images ?? [])
    return autoPickLineId ? [...ls, { ...newLine(ls), id: autoPickLineId }] : ls
  })
  const [assetsOpen, setAssetsOpen] = useState(initialPanel === 'assets') // the Assets sub-panel
  const [uploadingByLine, setUploadingByLine] = useState<Record<string, number>>({})
  // A video link typed on some line but not yet added — blocks leaving the panel and saving.
  const [linksPending, setLinksPending] = useState(false)
  // Highlight missing names / bad FA links once the user has tried to leave or save.
  const [showLineProblems, setShowLineProblems] = useState(false)
  const lineIssues = lineProblems(lines)
  const PENDING_MSG = 'A video link is typed but not added yet — add it (or clear the box) first.'
  const closeAssets = () => {
    if (linksPending || lineIssues.length) return setShowLineProblems(true)
    setShowLineProblems(false)
    setImgError(null)
    setAssetsOpen(false)
  }
  const assetLineCount = lines.filter((l) => !lineIsEmpty(l)).length
  const hasAssets = assetLineCount > 0

  // ── Save assets on their own ────────────────────────────────────
  // An existing task's Assets panel commits its lines + images straight away, built on
  // the task's CURRENT stored values — so the rest of the form (saved or not) is left
  // exactly as it is. The saved task then becomes this form's baseline, so a later
  // "Save changes" neither sees the assets as unsaved nor warns they "changed elsewhere".
  const assetSig = (ls: AssetLine[], imgIds: string[]) => JSON.stringify([linesSignature(cleanLines(ls)), [...imgIds].sort()])
  const baselineAssetSig = useMemo(
    () => (baseline ? assetSig(withLooseImages(normalizeLinks(baseline.links).lines, baseline.images ?? []), (baseline.images ?? []).map((i) => i.id)) : ''),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [baseline],
  )
  const assetsDirty = Boolean(baseline) && assetSig(lines, images.map((i) => i.id)) !== baselineAssetSig
  const [assetSaving, setAssetSaving] = useState(false)
  const [assetSaved, setAssetSaved] = useState(false)
  const [assetErr, setAssetErr] = useState<string | null>(null)
  const saveAssets = async () => {
    if (!baseline) return
    if (linksPending || lineIssues.length) return setShowLineProblems(true)
    const live = tasks.find((t) => t.id === baseline.id) ?? baseline
    const { id, createdAt: _c, updatedAt: _u, createdBy: _b, ...rest } = live
    const savedLines = cleanLines(lines)
    setAssetSaving(true)
    setAssetErr(null)
    try {
      const saved = await updateTask(id, { ...rest, images, links: { lines: savedLines } })
      // Images dropped before this save are gone for good now; start fresh bookkeeping.
      const keep = new Set(images.map((i) => i.id))
      purge([...initialIds.current, ...sessionIds.current].filter((x) => !keep.has(x)))
      initialIds.current = keep
      sessionIds.current = new Set()
      setBaseline(saved)
      setLines(withLooseImages(savedLines, images))
      setShowLineProblems(false)
      setAssetSaved(true)
    } catch (e) {
      setAssetErr(toMessage(e))
    } finally {
      setAssetSaving(false)
    }
  }
  useEffect(() => {
    if (assetsDirty) setAssetSaved(false)
  }, [assetsDirty])
  const [logOpen, setLogOpen] = useState(false) // per-task edit-log panel (existing tasks)
  // "Hide unused" — narrow each per-function picker to what this task actually
  // uses (selected work types / assets with a count), rather than every option
  // the function offers in Settings. Off when registering, because everything has
  // to be pickable; on when editing, where the task's own selection is the point
  // and the full catalogue is noise. Both are view-only — nothing is deselected.
  const [hideUnusedTypes, setHideUnusedTypes] = useState(Boolean(initial))
  const [hideUnusedAssets, setHideUnusedAssets] = useState(Boolean(initial))
  // An asset type just added via "+ Add" is pinned past the "hide unused" filter
  // so it can be typed into — it's still on 0, which the filter would otherwise
  // hide the instant it appeared. The pin is released on blur; if nothing (or 0)
  // was entered the row simply drops back out of view. Nothing is un-added: the
  // type stays on the function in Settings either way.
  const [pinnedAsset, setPinnedAsset] = useState<string | null>(null)
  const [lightbox, setLightbox] = useState<string | null>(null) // enlarged image URL
  const [submitting, setSubmitting] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  // Set after warning that the task changed elsewhere; the next Save overwrites.
  const [overwriteOk, setOverwriteOk] = useState(false)
  // True once the user has clicked the (greyed) register button and seen the
  // validation errors — only THEN do we offer "Save as draft".
  const [attempted, setAttempted] = useState(false)

  // Image bookkeeping for orphan cleanup. `sessionIds` = everything uploaded in
  // this form session; `initialIds` = what the task already had. Storage deletes
  // are deferred to save/cancel so cancelling truly discards all changes.
  const sessionIds = useRef<Set<string>>(new Set())
  const initialIds = useRef<Set<string>>(new Set((initial?.images ?? []).map((i) => i.id)))
  const imagesRef = useRef<TaskImage[]>(images)
  imagesRef.current = images
  const finalized = useRef(false) // true once save/cancel has reconciled deletions

  const handleResetForm = () => {
    setCode('')
    setName('')
    setSquad('' as Squad)
    setSquadTouched(false)
    setCampaign('')
    setCampaignTouched(false)
    setSize('M')
    setPeople([])
    setNote('')
    setStartDate('')
    setStartDateTouched(false)
    setEndDate('')
    setEndDateTouched(false)
    setHalf('H1')
    setHalfTouched(false)
    setMondayUrl('')
    setImages([])
    setLines([])
    setFnDrafts(() => {
      const drafts: Record<string, FnDraft> = {}
      for (const f of functionConfigs) {
        drafts[f.name] = emptyDraft()
      }
      return drafts
    })
    setActiveFn(functionConfigs[0]?.name ?? '')
    setPendingDisable(null)
    setErrors([])
    setAttempted(false)
  }

  // Upload demo images onto one asset line. Images only — videos are never uploaded
  // (they go in as YouTube / Vimeo links).
  const addFiles = async (files: FileList, lineId: string) => {
    setImgError(null)
    const all = Array.from(files)
    const videos = all.filter((f) => f.type.startsWith('video/'))
    const imgs = all.filter((f) => f.type.startsWith('image/'))
    if (videos.length) setImgError('Videos can’t be uploaded — add them as a YouTube or Vimeo link instead.')
    else if (imgs.length < all.length) setImgError('Only images (PNG, JPG, WebP, GIF) can be uploaded.')
    const remaining = MAX_IMAGES - images.length - uploading
    if (imgs.length > remaining) setImgError(`A task holds up to ${MAX_IMAGES} demo images — ${Math.max(0, remaining)} slot${remaining === 1 ? '' : 's'} left.`)
    const chosen = imgs.slice(0, Math.max(0, remaining))
    if (chosen.length === 0) return
    const bump = (d: number) => setUploadingByLine((m) => ({ ...m, [lineId]: Math.max(0, (m[lineId] ?? 0) + d) }))
    setUploading((n) => n + chosen.length)
    bump(chosen.length)
    await Promise.all(
      chosen.map(async (file) => {
        try {
          const { blob, width, height } = await compressToWebP(file)
          const img = await uploadImage(blob, width, height)
          sessionIds.current.add(img.id)
          setImages((prev) => [...prev, img])
          setLines((ls) => ls.map((l) => (l.id === lineId ? { ...l, imageIds: [...l.imageIds, img.id] } : l)))
        } catch (e) {
          setImgError(toMessage(e))
        } finally {
          setUploading((n) => n - 1)
          bump(-1)
        }
      }),
    )
  }

  // Removing only drops it from the form; the storage delete happens on save.
  const removeImage = (lineId: string, id: string) => {
    setImages((prev) => prev.filter((i) => i.id !== id))
    setLines((ls) => ls.map((l) => (l.id === lineId ? { ...l, imageIds: l.imageIds.filter((x) => x !== id) } : l)))
  }
  // A removed line takes its uploaded images with it (deleted from storage on save).
  const removeLine = (lineId: string) => {
    const drop = new Set(lines.find((l) => l.id === lineId)?.imageIds ?? [])
    if (drop.size) setImages((prev) => prev.filter((i) => !drop.has(i.id)))
    setLines((ls) => ls.filter((l) => l.id !== lineId))
  }

  // Fire-and-forget storage deletes (best-effort; never blocks the UI).
  const purge = (ids: Iterable<string>) => {
    for (const id of ids) void deleteImage(id).catch(() => {})
  }

  // After a successful save, delete images that are no longer part of the task
  // (removed originals + added-then-removed uploads).
  const reconcileSaved = (finalIds: Set<string>) => {
    finalized.current = true
    const orphans = [...initialIds.current, ...sessionIds.current].filter((id) => !finalIds.has(id))
    purge(orphans)
  }

  const handleCancel = () => {
    finalized.current = true
    purge(sessionIds.current) // nothing this session was committed
    onCancel?.()
  }

  // Safety net: if the form unmounts (e.g. modal X / Esc) without an explicit
  // save or cancel, clean up anything uploaded this session.
  useEffect(() => {
    return () => {
      if (!finalized.current) purge(sessionIds.current)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const parsed = useMemo(() => parseTaskCode(code), [code])
  const breakdownSum = useMemo(() => sumBreakdown(combined.breakdown), [combined])

  // ── Master-timeline envelope ────────────────────────────────────
  // Function timelines may reach past the master dates; the master auto-extends
  // (highlighted below) so it always covers them — the ENVELOPE is what's saved,
  // keeping the top-level dates the combined truth for every chart.
  const fnRange = useMemo(() => {
    let min: string | null = null
    let max: string | null = null
    let minFn = ''
    let maxFn = ''
    for (const [fnName, d] of Object.entries(fnDrafts)) {
      if (!d.enabled || !d.timelineOn) continue
      if (d.startDate && (!min || d.startDate < min)) {
        min = d.startDate
        minFn = fnName
      }
      if (d.endDate && (!max || d.endDate > max)) {
        max = d.endDate
        maxFn = fnName
      }
    }
    return { min, max, minFn, maxFn }
  }, [fnDrafts])
  const effectiveStart = fnRange.min && (!startDate || fnRange.min < startDate) ? fnRange.min : startDate
  const effectiveEnd = fnRange.max && (!endDate || fnRange.max > endDate) ? fnRange.max : endDate
  const startExtended = effectiveStart !== startDate
  const endExtended = effectiveEnd !== endDate

  // Half of year follows the END date (falls back to today's half when no end date
  // yet), until the user picks H1/H2 themselves (`halfTouched`).
  useEffect(() => {
    if (!halfTouched) setHalf(deriveHalf(effectiveEnd || todayISO()))
  }, [effectiveEnd, halfTouched])


  // End date estimated from start date + the (configurable) size duration.
  const suggestedEnd = useMemo(
    () => (startDate ? addDaysISO(startDate, settings.sizeDurations[size]) : ''),
    [startDate, size, settings.sizeDurations],
  )
  const durationLabel = formatDurationDays(settings.sizeDurations[size])
  // Auto-fill the end date from the estimate until the user sets it themselves.
  useEffect(() => {
    if (!endDateTouched && suggestedEnd) setEndDate(suggestedEnd)
  }, [suggestedEnd, endDateTouched])
  const endIsAuto = Boolean(suggestedEnd) && !endDateTouched && endDate === suggestedEnd

  // The task (if any) already using the entered code — registering a duplicate
  // is hard-blocked (codes key the CSV merge-import), with a jump-to-it button.
  const dupTask = useMemo(() => {
    const c = code.trim().toUpperCase()
    if (!c) return null
    return tasks.find((t) => t.id !== initial?.id && t.code.trim().toUpperCase() === c) ?? null
  }, [code, tasks, initial])

  // Live notice for the task code: wrong format or already used by another task.
  const codeError = useMemo(() => {
    const c = code.trim()
    if (!c) return null
    if (!parsed.valid) return 'Code must look like 26.0608.A (YY.MMDD.seq).'
    if (dupTask) return 'This code is already used by another task.'
    return null
  }, [code, parsed, dupTask])

  const setDraftBreakdown = (fnName: string, key: string, value: number) => {
    setFnDrafts((prev) => {
      const d = prev[fnName] ?? emptyDraft()
      return { ...prev, [fnName]: { ...d, breakdown: { ...d.breakdown, [key]: Math.max(0, value || 0) } } }
    })
  }

  const toggleDraftType = (fnName: string, t: string) => {
    setFnDrafts((prev) => {
      const d = prev[fnName] ?? emptyDraft()
      const types = d.types.includes(t) ? d.types.filter((x) => x !== t) : [...d.types, t]
      return { ...prev, [fnName]: { ...d, types } }
    })
  }

  // Auto-fill the start date from a valid code — unless the user has set it themselves.
  // (Half of year follows the END date, handled by the effect below.)
  const fillDateFromCode = (codeValue: string) => {
    const p = parseTaskCode(codeValue)
    if (p.valid && p.iso && !startDateTouched) {
      setStartDate(p.iso)
    }
  }

  // Pasting "[26.0608.A] ISC Roadshow 2026…" pulls the code out and fills it + the date.
  // Also the single-field parser: a leading "[code]" lifts into the code, the rest is the name.
  const onNameChange = (value: string) => {
    const parts = splitPastedName(value)
    if (parts.code !== undefined) {
      setCode(parts.code)
      setName(parts.name)
      fillDateFromCode(parts.code)
    } else {
      setName(value)
    }
  }

  const onStartDateChange = (value: string) => {
    setStartDate(value)
    setStartDateTouched(true)
  }

  const onEndDateChange = (value: string) => {
    setEndDate(value)
    setEndDateTouched(true)
  }


  // Prefill from a monday.com board item — only task-level fields (name, code,
  // timeline → dates, size, people); it never touches the per-function tabs, so
  // it's safe alongside the function-tab rework.
  const mondayEnabled = useMemo(isMondayLookupEnabled, [])
  const applyMondayHit = (hit: MondayHit) => {
    setName(hit.name)
    if (hit.code) setCode(hit.code)
    if (hit.startDate) {
      setStartDate(hit.startDate)
      setStartDateTouched(true)
    } else if (hit.code) {
      // No timeline on the item — fall back to the code-derived start date.
      fillDateFromCode(hit.code)
    }
    if (hit.endDate) {
      setEndDate(hit.endDate)
      setEndDateTouched(true)
    }
    if (hit.size) setSize(hit.size)
    // Map monday assignees → app people via the Settings monday-id map.
    const resolvedPeople = resolvePeopleFromMonday(hit.mondayPeopleIds, settings.peopleMondayIds, settings.people)
    if (resolvedPeople.length) setPeople(resolvedPeople)
    if (hit.url) {
      setMondayUrl(hit.url)
    } else if (hit.boardId && hit.id) {
      setMondayUrl(`https://rmit.monday.com/boards/${hit.boardId}/pulses/${hit.id}`)
    } else if (hit.id) {
      const fallbackBid = settings.mondayBoardIds[0]
      setMondayUrl(fallbackBid ? `https://rmit.monday.com/boards/${fallbackBid}/pulses/${hit.id}` : `https://rmit.monday.com/pulses/${hit.id}`)
    }
  }

  // The code is optional; if given, it must still be valid & unique. Everything
  // else — including start and end dates — is required, and total assets must be
  // positive. Per-tab: every ENABLED function needs a work type, and a switched-on
  // function timeline needs both dates in order.
  const validate = (): string[] => {
    const errs: string[] = []
    if (codeError) errs.push(codeError)
    if (!name.trim()) errs.push('Task name is required.')
    if (!squad) errs.push('Squad is required.')
    if (!campaign) errs.push('Campaign is required.')
    if (enabledCount === 0) errs.push('Enable at least one function tab.')
    for (const f of functionConfigs) {
      const d = fnDrafts[f.name]
      if (!d?.enabled) continue
      if (d.types.length === 0) errs.push(`${f.name} Team: select at least one work type.`)
      if (d.timelineOn) {
        if (!d.startDate || !d.endDate)
          errs.push(`${f.name} Team: set both timeline dates (or switch its timeline off).`)
        else if (d.endDate < d.startDate)
          errs.push(`${f.name} Team: timeline end must be on or after its start.`)
      }
    }
    if (breakdownSum <= 0) errs.push('Total assets must be greater than 0.')
    if (people.length === 0) errs.push('Assign at least one person in charge.')
    if (!effectiveStart) errs.push('Start date is required.')
    if (!effectiveEnd) errs.push('End date is required.')
    else if (effectiveStart && effectiveEnd < effectiveStart)
      errs.push('End date must be on or after the start date.')
    return errs
  }

  // The submit button LOOKS greyed while invalid (a hint) but stays clickable —
  // clicking runs validate() and surfaces what's missing (scrolled into view)
  // instead of a silently-disabled button. `errorsRef` is that summary up top.
  const canSubmit = validate().length === 0
  // Draft save: offered ONLY after the user has tried to register and seen the
  // errors (`attempted`). A NAME is the one hard requirement (a code alone doesn't
  // count), and a broken/duplicate code still blocks — codes must stay valid. While
  // draftable the button flips to "Save as draft"; completing everything flips back.
  const canDraft = attempted && !canSubmit && name.trim().length > 0 && !codeError
  const errorsRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (errors.length) errorsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [errors])

  // When editing, keep "Save changes" disabled until a field actually differs
  // from the loaded task. (New tasks have no baseline, so they're always "dirty".)
  const initialSig = useMemo(
    () =>
      baseline
        ? taskSignature({
            squad: baseline.squad,
            campaign: baseline.campaign,
            code: baseline.code,
            name: baseline.name,
            types: baseline.types,
            people: baseline.people,
            assetBreakdown: baseline.assetBreakdown,
            startDate: baseline.startDate ?? null,
            endDate: baseline.endDate ?? null,
            half: baseline.half,
            size: baseline.size,
            note: baseline.note ?? '',
            images: (baseline.images ?? []).map((i) => i.id),
            lines: withLooseImages(normalizeLinks(baseline.links).lines, baseline.images ?? []),
            // A legacy task's slice-equivalent matches the seeded form state, so
            // simply opening it is never "dirty".
            functionData: baseline.functionData ?? legacyFunctionData(baseline, settings.functions),
            mondayUrl: baseline.mondayUrl,
          })
        : null,
    [baseline, settings.functions],
  )
  const dirty =
    !initial ||
    taskSignature({
      squad,
      campaign,
      code,
      name,
      types: combined.types,
      people,
      assetBreakdown: combined.breakdown,
      startDate: effectiveStart || null,
      endDate: effectiveEnd || null,
      half,
      size,
      note,
      images: images.map((i) => i.id),
      lines,
      functionData: draftsToFunctionData(fnDrafts),
      mondayUrl,
    }) !== initialSig

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    // Never save while a video link sits typed-but-unchecked, or an asset line is
    // nameless / has a broken FA link — not even as a draft.
    if (linksPending || lineIssues.length) {
      setShowLineProblems(true)
      setErrors([...(linksPending ? [PENDING_MSG] : []), ...lineIssues.map((p) => `Assets — ${p}`)])
      return
    }
    const errs = validate()
    // Incomplete but named (and the code, if any, is clean) → save as a DRAFT:
    // lands in the task list (faded) but contributes nothing to the dashboard.
    // `canDraft` is only true AFTER a first failed attempt, so the very first
    // click on an incomplete form just reveals the errors (never a silent draft).
    const asDraft = errs.length > 0 && canDraft
    if (errs.length && !asDraft) {
      setAttempted(true) // reveal errors + unlock "Save as draft" for the next click
      setErrors(errs)
      return
    }
    // Changed elsewhere since this form opened (e.g. asset counts in the Assets tab,
    // or another editor)? Saving would silently put the old values back — say so
    // first; a second Save overwrites deliberately. (Starring is ignored: the
    // header star saves on its own while the form is open.)
    if (baseline && !overwriteOk) {
      const live = tasks.find((t) => t.id === baseline.id)
      const elsewhere =
        live && live.updatedAt !== baseline.updatedAt ? diffTask(baseline, { ...live, starred: baseline.starred }) : []
      if (elsewhere.length) {
        setOverwriteOk(true)
        setErrors([
          `This task was changed elsewhere after you opened it (${elsewhere.slice(0, 3).join(' · ')}${
            elsewhere.length > 3 ? ` · +${elsewhere.length - 3} more` : ''
          }). Saving now would undo that — close and reopen it to start from the latest, or press Save again to overwrite.`,
        ])
        return
      }
    }
    setErrors([])
    setSubmitting(true)
    // Claim cleanup for this save up-front, so if the modal closes during/after
    // submit the unmount handler won't purge images we're about to keep. Released
    // again only if the save fails (so a later cancel can still clean up).
    finalized.current = true
    try {
      // Top-level fields carry the COMBINED roll-up (what all charts read);
      // the per-function slices ride alongside in functionData.
      await onSubmit({
        squad,
        campaign: campaign.trim(),
        code: code.trim(),
        name: name.trim(),
        types: combined.types,
        assetTotal: breakdownSum,
        assetBreakdown: combined.breakdown,
        people,
        startDate: effectiveStart || null,
        endDate: effectiveEnd || null,
        half,
        size,
        note: note.trim(),
        images,
        links: { lines: cleanLines(lines) },
        functionData: draftsToFunctionData(fnDrafts),
        // Completing a draft and saving normally clears the flag automatically.
        draft: asDraft,
        // Preserve the live starred value (toggled from the header, not this form).
        starred: liveStarred,
        mondayUrl: mondayUrl.trim() || undefined,
      })
      reconcileSaved(new Set(images.map((i) => i.id)))
    } catch (err) {
      finalized.current = false // save failed — let cancel/unmount clean up later
      setErrors([toMessage(err)])
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="task-form space-y-5">
      {/* Two tabs: the task's Details, and its Assets (asset lines — name, FA link, demo
          images / videos / PDFs). Leaving Assets checks its lines first (closeAssets). */}
      <div role="tablist" aria-label="Task" className="inline-flex items-center gap-0.5 rounded-xl bg-subtle p-1">
        {(
          [
            ['details', 'Details'],
            ['assets', 'Assets'],
          ] as const
        ).map(([key, label]) => {
          const on = key === 'assets' ? assetsOpen : !assetsOpen
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => (key === 'assets' ? setAssetsOpen(true) : assetsOpen && closeAssets())}
              className={cx(
                'inline-flex items-center gap-2 rounded-lg px-4 py-1.5 text-sm font-semibold transition',
                on ? 'bg-card text-ink shadow-sm ring-1 ring-line' : 'text-muted hover:text-ink',
              )}
            >
              {key === 'assets' && <Paperclip className="h-3.5 w-3.5" />}
              {label}
              {key === 'assets' && hasAssets && (
                <span className="rounded-full bg-emerald-500/15 px-1.5 text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{assetLineCount}</span>
              )}
            </button>
          )
        })}
      </div>
      {assetsOpen ? (
        // The Assets tab: centred at a comfortable reading width (the pop-up keeps its size).
        <div className="task-assets-panel mx-auto max-w-6xl space-y-4">
          {showLineProblems && (lineIssues.length > 0 || linksPending) && (
            <div className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm text-brand-700 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-300">
              <ul className="list-disc space-y-0.5 pl-4">
                {linksPending && <li>{PENDING_MSG}</li>}
                {lineIssues.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          {imgError && <p className="text-sm font-medium text-rmit-red">{imgError}</p>}
          <AssetLinesEditor
            autoPickLineId={autoPickLineId}
            lines={lines}
            onChange={setLines}
            onRemoveLine={removeLine}
            images={images}
            supportsImages={supportsImages}
            imagesLeft={Math.max(0, MAX_IMAGES - images.length - uploading)}
            maxImages={MAX_IMAGES}
            uploading={uploadingByLine}
            onUpload={(lineId, files) => void addFiles(files, lineId)}
            onRemoveImage={removeImage}
            onOpenImage={setLightbox}
            onPendingChange={setLinksPending}
            showProblems={showLineProblems}
            taskId={initial?.id}
          />
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
            {/* An existing task saves its assets right here; a new one with the task. */}
            <p
              className={cx(
                'mr-auto text-xs font-medium',
                assetErr ? 'text-rmit-red' : assetsDirty ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400',
              )}
            >
              {!baseline
                ? <span className="font-normal text-muted">Assets are saved with the new task.</span>
                : assetErr ?? (assetsDirty ? 'Unsaved asset changes' : assetSaved ? '✓ Assets saved' : '')}
            </p>
            {baseline ? (
              <>
                <button
                  type="button"
                  className="btn-primary disabled:opacity-40"
                  onClick={() => void saveAssets()}
                  disabled={!assetsDirty || assetSaving || uploading > 0}
                  title={uploading > 0 ? 'Wait for the uploads to finish' : undefined}
                >
                  {assetSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                  {assetSaving ? 'Saving…' : 'Save assets'}
                </button>
              </>
            ) : (
              <button type="button" className="btn-primary" onClick={closeAssets}>
                Back to details
              </button>
            )}
          </div>
        </div>
      ) : (
      <>
      {errors.length > 0 && (
        <div
          ref={errorsRef}
          className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-700 dark:border-brand-500/30 dark:bg-brand-500/10 dark:text-brand-300"
        >
          <p className="mb-1 font-semibold">Please fix the following before saving:</p>
          <ul className="list-disc space-y-0.5 pl-4">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Task code & name spans the full width up top — it's the primary field, so
          it's big and prominent. Everything else sits in the two-column grid below. */}
      <div className="mb-5 space-y-3 rounded-xl bg-subtle/40 p-4">
      {/* Code + Name — the task's identity, in one combined field. (The star
          lives in the modal header, toggled live — see TaskStar.) */}
      <CodeNameField
        code={code}
        name={name}
        parsed={parsed}
        codeError={codeError}
        filledIdentity={!!name.trim()}
        applyIdentity={onNameChange}
        setCode={setCode}
        setName={setName}
        mondayEnabled={mondayEnabled}
        mondayBoardIds={settings.mondayBoardIds}
        resolvePeople={(hit) =>
          resolvePeopleFromMonday(hit.mondayPeopleIds, settings.peopleMondayIds, settings.people)
        }
        onPick={applyMondayHit}
        searchOnOpen={!initial && !!initialName?.trim()}
      />
      {/* Duplicate code → jump straight to the task that owns it. */}
      {dupTask && onOpenExisting && (
        <button
          type="button"
          onClick={() => onOpenExisting(dupTask)}
          className="-mt-2 inline-flex items-center gap-1.5 rounded-lg border border-line bg-subtle px-2.5 py-1.5 text-xs font-semibold text-ink transition hover:border-rmit-red hover:text-rmit-red"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Edit the existing task instead — “{dupTask.name || dupTask.code}”
        </button>
      )}
      </div>

      {/* Two columns on desktop: the remaining detail groups on the left, the tall
          workload panel on the right (sitting below the task name). Stacks below lg. */}
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start lg:gap-x-12">
      {/* Left column — task details, kept dense so the stack stays compact */}
      <div className="space-y-3">
      {/* Group — classification (squad · campaign · size) */}
      <div className="rounded-xl bg-subtle/40 p-3.5">
      {/* Squad, Campaign & Task size on one line */}
      <div className="grid gap-4 sm:grid-cols-[1fr_1.3fr_1.1fr]">
        <div>
          <label className={cx('label', squad && 'is-filled')}>Squad</label>
          <select
            className={cx('input h-11', !squad && 'text-muted')}
            value={squad}
            onChange={(e) => {
              setSquadTouched(true)
              setSquad(e.target.value)
            }}
          >
            <option value="">(select squad)</option>
            {!squadOptions.includes(squad) && squad && <option value={squad}>{squad}</option>}
            {squadOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={cx('label', campaign && 'is-filled')}>Campaign</label>
          <select
            className={cx('input h-11', !campaign && 'text-muted')}
            value={campaign}
            onChange={(e) => {
              setCampaignTouched(true)
              setCampaign(e.target.value)
            }}
          >
            <option value="">(select campaign)</option>
            {!campaignOptions.includes(campaign) && campaign && <option value={campaign}>{campaign}</option>}
            {campaignOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label is-filled">Task size</label>
          <div className="grid grid-cols-5 gap-1.5">
            {SIZES.map((s) => {
              const active = size === s
              const color = SIZE_COLORS[s]
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSize(s)}
                  title={SIZE_DESCRIPTIONS[s]}
                  className={cx(
                    'rounded-lg border px-1 py-1.5 text-xs font-bold transition',
                    !active && 'border-line bg-card text-muted hover:border-navy-300 hover:text-ink',
                  )}
                  style={
                    active ? { backgroundColor: color, borderColor: color, color: readableOn(color) } : undefined
                  }
                >
                  {s}
                </button>
              )
            })}
          </div>
          <p className="mt-1.5 truncate text-xs text-muted">
            {SIZE_SHORT[size]} · {durationLabel}
          </p>
        </div>
      </div>
      </div>

      {/* Group 3 — assignment (people). Note field is hidden for now (kept in state
          so existing notes are preserved) — PIC spans the full width instead. */}
      <div className="rounded-xl bg-subtle/40 p-3.5">
        <label className={cx('label', people.length > 0 && 'is-filled')}>Person(s) in charge</label>
        <MultiSelect
          options={peopleOptions}
          value={people}
          onChange={setPeople}
          placeholder="Assign team members…"
          overflowCollapse
          searchable
        />
      </div>

      {/* Group 4 — timeline (start · end · half) */}
      <div className="rounded-xl bg-subtle/40 p-3.5">
      {/* Start / End / Half. The inputs show the ENVELOPE: when an enabled
          function timeline reaches outside the entered master dates, the master
          extends to cover it — highlighted amber so the extension is obvious. */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label className={cx('label', effectiveStart && 'is-filled')}>Start date</label>
          <input
            type="date"
            className={cx(
              'input h-11',
              startExtended && 'border-amber-400 ring-2 ring-amber-400/40 dark:border-amber-500/60',
            )}
            value={effectiveStart}
            onChange={(e) => onStartDateChange(e.target.value)}
          />
          {startExtended && (
            <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
              <CalendarClock className="h-3.5 w-3.5" /> Extended to cover {fnRange.minFn} Team’s timeline
            </p>
          )}
          {!startExtended && !startDateTouched && parsed.valid && parsed.iso && parsed.iso === startDate && (
            <p className="mt-1.5 inline-flex items-center gap-1 text-xs text-accent-green">
              <Sparkles className="h-3.5 w-3.5" /> Auto-set from code
            </p>
          )}
        </div>
        <div>
          <label className={cx('label', effectiveEnd && 'is-filled')}>End date</label>
          <input
            type="date"
            className={cx(
              'input h-11',
              endExtended && 'border-amber-400 ring-2 ring-amber-400/40 dark:border-amber-500/60',
            )}
            value={effectiveEnd}
            min={effectiveStart || undefined}
            onChange={(e) => onEndDateChange(e.target.value)}
          />
          {endExtended && (
            <p className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
              <CalendarClock className="h-3.5 w-3.5" /> Extended to cover {fnRange.maxFn} Team’s timeline
            </p>
          )}
          {!endExtended && endIsAuto && (
            <p className="mt-1.5 text-xs text-accent-green">
              Auto-set from {size} size ({durationLabel})
            </p>
          )}
        </div>
        <div>
          <label className="label is-filled">Half of year</label>
          <div className="flex gap-2">
            {(['H1', 'H2'] as Half[]).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => {
                  setHalf(h)
                  setHalfTouched(true)
                }}
                className={cx(
                  'flex-1 rounded-xl border px-3 py-2.5 text-sm font-semibold transition',
                  half === h
                    ? 'border-rmit-navy bg-rmit-navy text-white dark:border-navy-300 dark:bg-navy-300'
                    : 'border-line bg-card text-muted hover:border-navy-300',
                )}
              >
                {h}
              </button>
            ))}
          </div>
        </div>
      </div>
      </div>
      </div>

      {/* Right column — the tall workload panel */}
      {/* data-help: anchor for the Help-page screenshot of the function tabs. */}
      <div data-help="fn-workload">
      {/* ── Function-specific workload: one tab per GCMC function ────────── */}
      <Section
        first
        title="Workload by function"
        dotFilled={(() => {
          // Green only when every enabled tab has BOTH its dots green — i.e. ≥1 work
          // type AND ≥1 asset counted (matches the per-tab WORK TYPE(S)/ASSETS dots).
          const enabled = functionConfigs.filter((f) => fnDrafts[f.name]?.enabled)
          return (
            enabled.length > 0 &&
            enabled.every((f) => {
              const d = fnDrafts[f.name]!
              return d.types.length > 0 && sumBreakdown(d.breakdown) > 0
            })
          )
        })()}
        action={
          <span className="rounded-full border border-line px-2.5 py-0.5 text-xs font-semibold text-ink">
            {breakdownSum} total
          </span>
        }
      >
        {/* Chrome-style tabs: the ACTIVE tab merges into the settings panel below
            (same bg, open bottom, shared coloured outline) while the others sit as
            separate pills "outside", above the panel. Disabled tabs can't be
            selected — only their switch works — and when nothing is enabled the
            panel is hidden entirely, leaving just the bare tab pills. Tabs wrap to
            a 2nd row when narrow; the row touching the panel is the one that joins. */}
        {(() => {
          const activeCfg = functionConfigs.find((x) => x.name === activeFn)
          const activeDraft = activeCfg ? (fnDrafts[activeCfg.name] ?? emptyDraft()) : null
          const showBody = !!(activeCfg && activeDraft?.enabled)
          const col = functionColor(activeCfg?.color)

          const tabs = functionConfigs.map((f) => {
            const d = fnDrafts[f.name] ?? emptyDraft()
            const fcol = functionColor(f.color)
            const isSelected = activeFn === f.name
            const isActive = d.enabled && isSelected // enabled + selected → solid-fill chrome tab
            const tabTotal = sumBreakdown(d.breakdown)
            // The active tab is a SOLID chip in the function's colour, riding the
            // top edge of the (untouched, cleanly-rounded) panel — so there's no
            // shared-outline junction to glitch. Text/knob colour flips for light
            // fills (e.g. gold) via readableOn.
            const onFill = isActive ? readableOn(fcol.hex) : null
            return (
              <div
                key={f.name}
                style={isActive ? { backgroundColor: fcol.hex, borderColor: fcol.hex, color: onFill! } : undefined}
                className={cx(
                  // fn-tab drives the name marquee (hover); fn-tab-active keeps it
                  // scrolling while selected. Tabs are their natural (fixed-slot)
                  // width and left-packed; min-w-0 lets them SHRINK to fit only
                  // when there are enough to overflow the row (no grow → they don't
                  // stretch to fill the panel when there's room).
                  'fn-tab relative flex min-w-0 items-center gap-1.5 border-2 pt-1 pl-2 pr-1.5 text-xs font-semibold',
                  // The selected tab is taller and rides the panel — it drops its
                  // BOTTOM border and overlaps the panel's top edge by 2px (-mb-0.5)
                  // so it connects seamlessly. Non-selected tabs are shorter, borderless
                  // pills lifted clear of the panel (mb-1.5); the selected tab's extra
                  // bottom padding (pb-3.5) bridges that gap. Paddings are balanced so
                  // every tab's label sits on the same line.
                  isActive
                    ? 'fn-tab-active z-10 -mb-0.5 pb-3.5 rounded-t-lg border-b-0' // solid colour fill (inline) rides the panel edge
                    : isSelected
                      ? 'z-10 -mb-0.5 pb-3.5 rounded-t-lg border-b-0 border-navy-300 bg-card' // off + selected: neutral outline rides the panel
                      : 'mb-1.5 pb-1 rounded-lg border-transparent bg-subtle', // borderless pill, lifted above the panel
                  !d.enabled && !isSelected && 'opacity-60',
                )}
              >
                <button
                  type="button"
                  onClick={() => setActiveFn(f.name)}
                  className={cx(
                    'flex min-w-0 cursor-pointer items-center gap-1.5 py-1',
                    isActive ? '' : isSelected || d.enabled ? 'text-ink' : 'text-muted',
                  )}
                  style={isActive ? { color: onFill! } : undefined}
                  title={
                    d.enabled
                      ? `Edit ${f.name} Team’s workload`
                      : `View ${f.name} Team — use the switch to include it on this task`
                  }
                >
                  <span className="tab-marquee max-w-36">
                    <span>{f.name}</span>
                  </span>
                  {d.enabled && tabTotal > 0 && (
                    <span
                      className={cx(
                        'shrink-0 rounded-full px-1.5 text-[10px] font-bold leading-4',
                        isActive ? 'bg-white/25' : 'bg-card text-ink ring-1 ring-line',
                      )}
                    >
                      {tabTotal}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={d.enabled}
                  onClick={() => requestToggleFn(f.name)}
                  title={d.enabled ? `Exclude ${f.name} Team from this task` : `Include ${f.name} Team on this task`}
                  // On the coloured active tab a translucent track keeps the switch
                  // legible; inactive-but-on tabs carry the function's own colour.
                  style={
                    isActive
                      ? { backgroundColor: `${onFill!}59` }
                      : d.enabled
                        ? { backgroundColor: fcol.hex }
                        : undefined
                  }
                  className={cx(
                    'relative h-4 w-7 shrink-0 rounded-full transition-colors',
                    !isActive && !d.enabled && 'bg-line',
                  )}
                >
                  <span
                    className={cx(
                      'absolute top-0.5 h-3 w-3 rounded-full shadow transition-all',
                      d.enabled ? 'left-3.5' : 'left-0.5',
                    )}
                    style={{ backgroundColor: isActive ? onFill! : '#fff' }}
                  />
                </button>
              </div>
            )
          })

          // ONE row, no wrap: tabs flex to share the row and shrink to fit, so they
          // never overflow or wrap and the active chip always rides the panel's top
          // edge. `items-end` keeps every chip's bottom on that edge.
          const tabStrip = (
            <div ref={tabStripRef} className="flex items-end gap-1.5 px-3">
              {tabs}
            </div>
          )

          // No functions configured at all → nothing to show.
          if (functionConfigs.length === 0) return null

          // Selected tab is OFF (or nothing enabled yet) → show a prompt in the
          // panel instead of settings, so the right column is never empty. The tab
          // still rides the panel; its switch turns it on to reveal the controls.
          if (!showBody) {
            const pf = activeCfg ?? functionConfigs[0]
            const pcol = functionColor(pf.color)
            const pHasOffering =
              pf.workTypes.some((t) => settings.types.includes(t)) ||
              pf.assetTypes.some((t) => settings.assetTypes.includes(t))
            return (
              <div>
                {tabStrip}
                <div className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-navy-300 bg-card px-6 py-12 text-center">
                  <div className="space-y-1.5">
                    <p className="text-sm font-semibold text-ink">{pf.name} has no workload on this task yet</p>
                    <p className="mx-auto max-w-xs text-xs leading-relaxed text-muted">
                      Turn it on to record its work types and assets on this task — with the switch above or the button
                      below.
                    </p>
                    {!pHasOffering && (
                      <p className="mx-auto max-w-xs text-xs leading-relaxed text-muted">
                        It has none set up yet — add them in <strong className="text-ink">Settings → Functions</strong>.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => requestToggleFn(pf.name)}
                    style={{ backgroundColor: pcol.hex, color: readableOn(pcol.hex) }}
                    className="mt-1 inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-sm transition hover:opacity-90"
                  >
                    <ToggleRight className="h-4 w-4" />
                    Turn on {pf.name}
                  </button>
                </div>
              </div>
            )
          }

          const f = activeCfg as FunctionConfig
          const d = activeDraft as FnDraft
          // Tab options = this function's opted-in types (intersected with the
          // live master list), plus anything the task already has (config changes
          // never hide entered values).
          const tabTypes = withFallback(
            Array.from(new Set([...f.workTypes.filter((t) => settings.types.includes(t)), ...d.types])),
          )
          const tabAssets = withFallback(
            Array.from(
              new Set([
                ...f.assetTypes.filter((t) => settings.assetTypes.includes(t)),
                ...Object.keys(d.breakdown).filter((k) => (d.breakdown[k] ?? 0) > 0),
              ]),
            ),
          )
          const tabTotal = sumBreakdown(d.breakdown)
          // "Empty" tab = this function offers no real work OR asset types (only the
          // "Others" fallback) — nothing's been enabled for it in Settings yet.
          const emptyOffering =
            tabTypes.every((t) => t === FALLBACK_ITEM) && tabAssets.every((t) => t === FALLBACK_ITEM)

          // "+ Add" pickers: master types this tab doesn't offer yet (the fallback
          // is always present, so it's never a candidate).
          const workCandidates = settings.types.filter((t) => !tabTypes.includes(t) && t !== FALLBACK_ITEM)
          const assetCandidates = settings.assetTypes.filter((t) => !tabAssets.includes(t) && t !== FALLBACK_ITEM)
          // Adding a type opts THIS function into it (persisted) and, if brand-new,
          // appends it to the master list too — so it propagates to Settings. Work
          // types are also selected on the draft; assets just gain a counter.
          // Picking a merely-hidden type changes nothing in Settings (the tab
          // already offers it), so skip the write in that case — it only needs
          // un-hiding on the draft.
          const addWorkType = (type: string, isNew: boolean) => {
            const nextTypes = isNew && !settings.types.includes(type) ? [...settings.types, type] : settings.types
            const nextFns = settings.functions.map((fc) =>
              fc.name === f.name && !fc.workTypes.includes(type) ? { ...fc, workTypes: [...fc.workTypes, type] } : fc,
            )
            if (nextTypes !== settings.types || nextFns.some((fc, i) => fc !== settings.functions[i]))
              void saveSettings({ ...settings, types: nextTypes, functions: nextFns })
            if (!d.types.includes(type)) toggleDraftType(f.name, type)
          }
          const addAssetType = (type: string, isNew: boolean) => {
            const nextAssets =
              isNew && !settings.assetTypes.includes(type) ? [...settings.assetTypes, type] : settings.assetTypes
            const nextFns = settings.functions.map((fc) =>
              fc.name === f.name && !fc.assetTypes.includes(type) ? { ...fc, assetTypes: [...fc.assetTypes, type] } : fc,
            )
            if (nextAssets !== settings.assetTypes || nextFns.some((fc, i) => fc !== settings.functions[i]))
              void saveSettings({ ...settings, assetTypes: nextAssets, functions: nextFns })
            setPinnedAsset(type) // keep it on screen (and focused) on 0
          }
          // "Hide unused" is a per-tab view filter over this function's own
          // offering — the pills stay defined in Settings → Functions, they're
          // just not drawn. Assets count as used at any non-zero value.
          const shownTypes = hideUnusedTypes ? tabTypes.filter((t) => d.types.includes(t)) : tabTypes
          const shownAssets = hideUnusedAssets
            ? tabAssets.filter((a) => (d.breakdown[a] || 0) !== 0 || a === pinnedAsset)
            : tabAssets
          // …and whatever that filter is swallowing goes into "+ Add", so the tab's
          // own types stay reachable while hidden. Both collapse to [] with the
          // switch off, which is exactly the old "only what's not on screen" list.
          const hiddenTypes = tabTypes.filter((t) => !shownTypes.includes(t))
          const hiddenAssets = tabAssets.filter((a) => !shownAssets.includes(a))
          // Just switched on → play the one-shot reveal (sweep + staggered blocks).
          const reveal = justEnabledFn === f.name
          return (
            <div>
              {tabStrip}
              <div
                className={cx(
                  // NB: no `overflow-hidden` — it used to crop the "+ Add" type
                  // picker, which drops out of the panel's bottom edge. The reveal
                  // sweep clips itself (its own wrapper below) and fn-panel-in is
                  // only opacity/scale, so nothing here needs the panel to clip.
                  'relative space-y-4 rounded-xl border-2 bg-card p-4',
                  reveal && 'animate-fn-panel-in',
                )}
                style={{ borderColor: col.hex }}
              >
                {/* Light beam sweeping across the freshly-revealed panel. */}
                {reveal && (
                  <span className="pointer-events-none absolute inset-0 z-10 overflow-hidden rounded-xl">
                    <span
                      className="animate-fn-sweep absolute inset-y-0 left-0 w-1/3"
                      style={{
                        background: `linear-gradient(90deg, transparent, ${col.hex}59, transparent)`,
                      }}
                    />
                  </span>
                )}
                {emptyOffering && (
                  <div className="rounded-lg border border-dashed border-line bg-subtle/50 px-3 py-2.5 text-xs leading-relaxed text-muted">
                    No work or asset types are enabled for <strong className="text-ink">{f.name}</strong> yet. Add
                    them here with <strong className="text-ink">+ Add</strong>, or enable them in{' '}
                    <strong className="text-ink">Settings → Functions</strong>.
                  </div>
                )}
                <div
                  className={cx(reveal && 'animate-fn-rise')}
                  style={reveal ? ({ '--fn-delay': '60ms' } as React.CSSProperties) : undefined}
                >
                  <div className="mb-2 flex items-center gap-2">
                    <label className={cx('label !mb-0', d.types.length > 0 && 'is-filled')}>Work type(s)</label>
                    <HideUnusedSwitch
                      on={hideUnusedTypes}
                      onToggle={() => setHideUnusedTypes((v) => !v)}
                      accent={col.hex}
                      noun="work types"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {hideUnusedTypes && shownTypes.length === 0 && (
                      <p className="py-1 text-xs text-faint">
                        None selected — switch off <strong className="font-semibold text-muted">Hide unused</strong> to
                        pick one.
                      </p>
                    )}
                    {shownTypes.map((t) => {
                      const active = d.types.includes(t)
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => toggleDraftType(f.name, t)}
                          aria-pressed={active}
                          className={cx(
                            'rounded-xl border px-3 py-2 text-xs leading-5 transition',
                            // Selected = thick function-colour outline + faint tint;
                            // inactive = thin line border.
                            active
                              ? 'border-2 font-semibold text-ink'
                              : 'border-line bg-subtle font-medium text-muted hover:text-ink dark:bg-card dark:hover:border-navy-300',
                          )}
                          style={active ? { borderColor: col.hex, backgroundColor: `${col.hex}1a` } : undefined}
                        >
                          {t}
                        </button>
                      )
                    })}
                    <AddTypeInline
                      noun="work type"
                      candidates={workCandidates}
                      hiddenOnTab={hiddenTypes}
                      masterAll={settings.types}
                      onAdd={addWorkType}
                    />
                  </div>
                </div>

                <div
                  // Hairline in the function's own colour rather than border-line —
                  // inside a colour-outlined panel a neutral grey rule reads as a
                  // seam between two panels instead of a division within one.
                  className={cx('border-t pt-4', reveal && 'animate-fn-rise')}
                  style={{
                    borderTopColor: `${col.hex}2e`,
                    ...(reveal ? ({ '--fn-delay': '150ms' } as React.CSSProperties) : {}),
                  }}
                >
                  <div className="mb-2 flex items-center gap-2">
                    <label className={cx('label !mb-0', tabTotal > 0 && 'is-filled')}>Assets</label>
                    <span className="rounded-full border border-line bg-card px-2.5 py-0.5 text-xs font-semibold text-ink">
                      {tabTotal} total
                    </span>
                    <HideUnusedSwitch
                      on={hideUnusedAssets}
                      onToggle={() => setHideUnusedAssets((v) => !v)}
                      accent={col.hex}
                      noun="asset types"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {hideUnusedAssets && shownAssets.length === 0 && (
                      <p className="py-1 text-xs text-faint">
                        Nothing counted yet — switch off{' '}
                        <strong className="font-semibold text-muted">Hide unused</strong> to enter a number.
                      </p>
                    )}
                    {shownAssets.map((assetName) => (
                      <AssetInput
                        key={assetName}
                        label={assetName}
                        value={d.breakdown[assetName] || 0}
                        onChange={(v) => setDraftBreakdown(f.name, assetName, v)}
                        accent={col.hex}
                        focusOnMount={assetName === pinnedAsset}
                        // Release the pin once they leave the field. A real number
                        // keeps the row on merit; 0 lets the filter take it back.
                        onSettle={() => assetName === pinnedAsset && setPinnedAsset(null)}
                      />
                    ))}
                    <AddTypeInline
                      noun="asset type"
                      candidates={assetCandidates}
                      hiddenOnTab={hiddenAssets}
                      masterAll={settings.assetTypes}
                      onAdd={addAssetType}
                    />
                  </div>
                </div>

                <div
                  className={cx(reveal && 'animate-fn-rise')}
                  style={reveal ? ({ '--fn-delay': '240ms' } as React.CSSProperties) : undefined}
                >
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={d.timelineOn}
                      onClick={() => patchDraft(f.name, { timelineOn: !d.timelineOn })}
                      className={cx(
                        'relative h-4 w-7 shrink-0 rounded-full transition-colors',
                        !d.timelineOn && 'bg-line',
                      )}
                      style={d.timelineOn ? { backgroundColor: col.hex } : undefined}
                    >
                      <span
                        className={cx(
                          'absolute top-0.5 h-3 w-3 rounded-full bg-white shadow transition-all',
                          d.timelineOn ? 'left-3.5' : 'left-0.5',
                        )}
                      />
                    </button>
                    <span className="text-xs font-semibold text-ink">Function-specific timeline</span>
                    <span className="text-[11px] text-faint">
                      {d.timelineOn
                        ? '— on: this function has its own dates'
                        : '— off: this function follows the master timeline below'}
                    </span>
                  </div>
                  {d.timelineOn && (
                    <div className="mt-3 grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className={cx('label', d.startDate && 'is-filled')}>Start date</label>
                        <input
                          type="date"
                          className="input h-11"
                          value={d.startDate}
                          onChange={(e) => patchDraft(f.name, { startDate: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className={cx('label', d.endDate && 'is-filled')}>End date</label>
                        <input
                          type="date"
                          className="input h-11"
                          value={d.endDate}
                          min={d.startDate || undefined}
                          onChange={(e) => patchDraft(f.name, { endDate: e.target.value })}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )
        })()}
      </Section>
      </div>
      </div>

      {initial?.mondayUrl?.trim() && mondayUrl.trim() && (
        <MondayWorkloadButton
          key={initial?.id ?? 'new'}
          task={initial}
          blockedReason={submitting ? 'Wait for the task to finish saving.'
            : !initial ? 'Save this task, then reopen it to confirm workload entry.'
            : dirty ? 'Save your changes, then reopen this task to confirm workload entry.' : undefined}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-3 pt-2">
        <div className="flex items-center gap-2">
          {mondayUrl ? (
            <a
              href={mondayUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`Open on monday.com (${mondayUrl})`}
              className="inline-flex items-center justify-center rounded-lg border border-line bg-subtle p-1.5 transition hover:bg-card hover:border-brand-300"
            >
              <img src="/monday.svg" alt="Monday.com" className="h-4 w-4" />
            </a>
          ) : (
            <span
              title="No monday.com link attached (auto-fills when selecting a monday result)"
              className="inline-flex items-center justify-center rounded-lg border border-line bg-subtle p-1.5 opacity-40 cursor-not-allowed"
            >
              <img src="/monday.svg" alt="Monday.com" className="h-4 w-4 grayscale" />
            </span>
          )}
          {/* Hidden (code kept): the monday "Assets tab" shortcut clashed with the Assets button. */}
          {!SHOW_ASSETS_TAB_LINK ? null : assetsTabUrl(mondayUrl, initial?.id) ? (
            <a
              href={assetsTabUrl(mondayUrl, initial?.id)!}
              target="_blank"
              rel="noopener noreferrer"
              title="Open the Assets tab — asset lines, people in charge and progress for this task"
              aria-label="Open Assets tab"
              className="inline-flex items-center justify-center rounded-lg border border-line bg-subtle p-1.5 text-muted transition hover:bg-card hover:border-brand-300 hover:text-ink"
            >
              <ListChecks className="h-4 w-4" />
            </a>
          ) : (
            <span
              title="Save the task first to open its Assets tab"
              className="inline-flex items-center justify-center rounded-lg border border-line bg-subtle p-1.5 text-muted opacity-40 cursor-not-allowed"
            >
              <ListChecks className="h-4 w-4" />
            </span>
          )}
          {initial && (
            <button
              type="button"
              onClick={() => setLogOpen(true)}
              title="Edit log — every recorded change to this task"
              aria-label="Edit log"
              className="inline-flex items-center justify-center rounded-lg p-1.5 text-muted transition hover:bg-navy-50 hover:text-rmit-navy dark:hover:bg-white/10 dark:hover:text-white"
            >
              <History className="h-4 w-4" />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              title="Remove task"
              aria-label="Remove task"
              className="inline-flex items-center justify-center rounded-lg p-1.5 text-muted transition hover:bg-brand-50 hover:text-rmit-red dark:hover:bg-brand-500/15 dark:hover:text-brand-300"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="flex gap-2">
          {!initial && (
            <button
              type="button"
              className="btn-outline inline-flex items-center gap-1.5"
              onClick={handleResetForm}
              title="Reset all fields in this task creation panel"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
          {onCancel && (
            <button type="button" className="btn-outline" onClick={handleCancel}>
              Cancel
            </button>
          )}
          <button
            type="submit"
            className={cx(
              // Draft-save gets a neutral treatment so it reads as the "incomplete"
              // path, distinct from the normal red register/save.
              canDraft
                ? 'btn bg-subtle text-ink hover:bg-line focus:ring-2 focus:ring-line'
                : 'btn-primary',
              !canSubmit && !canDraft && !submitting && dirty && 'opacity-50',
            )}
            disabled={submitting || !dirty}
            title={canDraft ? 'Required fields are still missing — saves as a draft (kept out of the dashboard)' : undefined}
          >
            {submitting ? 'Saving…' : canDraft ? 'Save as draft' : submitLabel}
          </button>
        </div>
      </div>
      </>
      )}
      {lightbox && <ImageLightbox src={lightbox} onClose={() => setLightbox(null)} />}

      {/* Confirm before switching off a function tab that already has values. */}
      <Modal
        open={pendingDisable !== null}
        onClose={() => setPendingDisable(null)}
        title="Turn off this function?"
        footer={
          <>
            <button className="btn-outline" type="button" onClick={() => setPendingDisable(null)}>
              Keep it on
            </button>
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                if (pendingDisable) disableFn(pendingDisable)
                setPendingDisable(null)
              }}
            >
              Turn off
            </button>
          </>
        }
      >
        {pendingDisable && (
          <div className="flex gap-3 rounded-xl bg-brand-50 p-3 text-sm text-brand-700 dark:bg-brand-500/10 dark:text-brand-300">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <p>
              <strong>{pendingDisable} Team</strong> already has work types, assets or a timeline filled in.
              Turning it off keeps the values in this form (switch it back on to restore them), but they
              will be <strong>dropped when the task is saved</strong>.
            </p>
          </div>
        )}
      </Modal>

      {/* Per-task edit log — live task (freshest log), falling back to the prop. */}
      {initial && (
        <TaskLogModal
          task={tasks.find((t) => t.id === initial.id) ?? initial}
          open={logOpen}
          onClose={() => setLogOpen(false)}
        />
      )}
    </form>
  )
}
