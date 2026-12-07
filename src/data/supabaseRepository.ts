import { AssetLinesNotSetUpError, normalizeBoard, type AssetBoard } from '../lib/assetLines'
import { normalizeCustomHolidays } from '../lib/holidays'
import type { AppSettings, Task, TaskImage, TaskInput } from '../types'
import type { Repository } from './repository'
import type { SnapshotMeta, SnapshotPayload } from '../lib/snapshot'
import { getSupabase } from '../lib/supabaseClient'
import {
  DEFAULT_SETTINGS,
  canonicalAssetName,
  normalizeFunctionData,
  normalizeFunctions,
  normalizeKeywordMap,
  normalizeMondayBoards,
  normalizeChartGroups,
  normalizeVideoCategories,
  normalizeVideoHubPrefs,
  normalizeHubVideos,
  normalizeStandalonePublications,
  normalizePublicationView,
  normalizeAssetRates,
  normalizeRateLog,
  normalizeSizeDurations,
} from '../constants'
import {
  renameAssetTypeInFunctionData,
  renameFunctionKey,
  renameWorkTypeInFunctionData,
} from '../lib/functionData'
import { rowToTask, taskInputToRow, taskToRow } from './mappers'

const SETTINGS_ID = 'app'
/** Public Storage bucket for task images (created by supabase/schema.sql). */
const IMAGE_BUCKET = 'task-images'
/** Private Storage bucket for year-snapshot JSON blobs (created by supabase/schema.sql). */
const SNAPSHOT_BUCKET = 'snapshots'

/** True if a Supabase error means a table/relation is missing (pre-migration). */
function isMissingRelation(err: unknown): boolean {
  const e = err as { code?: string; message?: string } | null
  return (
    e?.code === '42P01' ||
    e?.code === 'PGRST205' ||
    (e?.message ?? '').toLowerCase().includes('does not exist')
  )
}

const SNAPSHOT_SETUP_MSG =
  "Snapshots aren't set up yet — run supabase/schema.sql to create the snapshots table + bucket."


interface SnapshotRow {
  id: string
  year: number
  years?: number[] | null
  name: string | null
  comment: string | null
  created_by: string | null
  task_count: number | null
  image_count: number | null
  bytes: number | null
  app_version: string | null
  storage_path: string
  created_at: string
}
function snapshotRowToMeta(row: SnapshotRow): SnapshotMeta {
  return {
    id: row.id,
    year: row.year,
    // Explicit column wins; older rows (no `years` column) fall back to [year].
    years: Array.isArray(row.years) ? row.years : row.year != null ? [row.year] : [],
    name: row.name ?? '',
    comment: row.comment ?? '',
    createdAt: row.created_at,
    createdBy: row.created_by ?? null,
    taskCount: row.task_count ?? 0,
    imageCount: row.image_count ?? 0,
    bytes: row.bytes ?? 0,
    appVersion: row.app_version ?? '',
  }
}
function metaToSnapshotRow(meta: SnapshotMeta, path: string) {
  return {
    id: meta.id,
    year: meta.year,
    years: meta.years,
    name: meta.name,
    comment: meta.comment,
    created_by: meta.createdBy,
    task_count: meta.taskCount,
    image_count: meta.imageCount,
    bytes: meta.bytes,
    app_version: meta.appVersion,
    storage_path: path,
    created_at: meta.createdAt,
  }
}

/** True if a Supabase error is complaining about a missing `note` column (pre-migration). */
function isMissingNoteColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('note') && (msg.includes('column') || msg.includes('schema cache'))
}

/** Drop the `note` key from a row (used to retry when the column isn't there yet). */
function stripNote<T extends { note?: unknown }>(row: T): Omit<T, 'note'> {
  const { note: _drop, ...rest } = row
  return rest
}

/** True if a Supabase error is complaining about a missing `squads` column (pre-migration). */
function isMissingSquadsColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('squads') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing `size_durations` column (pre-migration). */
function isMissingSizeDurationsColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('size_durations') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing `allow_remove_used` column (pre-migration). */
function isMissingAllowRemoveColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('allow_remove_used') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing `people_monday` column (pre-migration). */
function isMissingPeopleMondayColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('people_monday') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing `monday_boards` column (pre-migration). */
function isMissingMondayBoardsColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('monday_boards') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing snapshot `years` column (pre-migration). */
function isMissingSnapshotYearsColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('years') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing `monday_board_names` column (pre-migration). */
function isMissingBoardNamesColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('monday_board_names') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing keyword column (pre-migration). */
function isMissingKeywordsColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return (
    (msg.includes('squad_keywords') || msg.includes('campaign_keywords')) &&
    (msg.includes('column') || msg.includes('schema cache'))
  )
}

/** True if a Supabase error is complaining about a missing settings `hub_videos` column (pre-migration). */
function isMissingPublicationViewColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('publication_view') && (msg.includes('column') || msg.includes('schema cache'))
}

function isMissingPublicationsColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('publications') && (msg.includes('column') || msg.includes('schema cache'))
}

function isMissingHubVideosColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('hub_videos') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing settings `video_hub` column (pre-migration). */
function isMissingVideoHubColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('video_hub') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing settings `video_categories` column (pre-migration). */
function isMissingVideoCategoriesColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('video_categories') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing `chart_groups` column (pre-migration). */
/** True if a Supabase error is complaining about a missing settings `custom_holidays` column (pre-migration). */
function isMissingCustomHolidaysColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('custom_holidays') && (msg.includes('column') || msg.includes('schema cache'))
}

function isMissingChartGroupsColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('chart_groups') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing `asset_rates_log` column (pre-migration). */
function isMissingRateLogColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('asset_rates_log') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing `asset_rates` column (pre-migration). */
function isMissingAssetRatesColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('asset_rates') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing `created_by` column (pre-migration). */
function isMissingCreatedByColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('created_by') && (msg.includes('column') || msg.includes('schema cache'))
}

/** Drop the `created_by` key from a row (used to retry when the column isn't there yet). */
function stripCreatedBy<T extends { created_by?: unknown }>(row: T): Omit<T, 'created_by'> {
  const { created_by: _drop, ...rest } = row
  return rest
}

/** True if a Supabase error is complaining about a missing `images` column (pre-migration). */
function isMissingImagesColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('images') && (msg.includes('column') || msg.includes('schema cache'))
}

/** Drop the `images` key from a row (used to retry when the column isn't there yet). */
function stripImages<T extends { images?: unknown }>(row: T): Omit<T, 'images'> {
  const { images: _drop, ...rest } = row
  return rest
}

/** True if a Supabase error is complaining about a missing `function_data` column (pre-migration). */
function isMissingFunctionDataColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('function_data') && (msg.includes('column') || msg.includes('schema cache'))
}

/** Drop the `function_data` key from a row (used to retry when the column isn't there yet). */
function stripFunctionData<T extends { function_data?: unknown }>(row: T): Omit<T, 'function_data'> {
  const { function_data: _drop, ...rest } = row
  return rest
}

/** True if a Supabase error is complaining about a missing `functions` column (pre-migration). */
function isMissingFunctionsColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('functions') && (msg.includes('column') || msg.includes('schema cache'))
}

/** True if a Supabase error is complaining about a missing tasks `draft` column (pre-migration). */
function isMissingDraftColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('draft') && (msg.includes('column') || msg.includes('schema cache'))
}

/** Drop the `draft` key from a row (used to retry when the column isn't there yet). */
function stripDraft<T extends { draft?: unknown }>(row: T): Omit<T, 'draft'> {
  const { draft: _drop, ...rest } = row
  return rest
}

/** True if a Supabase error is complaining about a missing tasks `starred` column (pre-migration). */
function isMissingStarredColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('starred') && (msg.includes('column') || msg.includes('schema cache'))
}

/** Drop the `starred` key from a row (used to retry when the column isn't there yet). */
function stripStarred<T extends { starred?: unknown }>(row: T): Omit<T, 'starred'> {
  const { starred: _drop, ...rest } = row
  return rest
}

/** True if a Supabase error is complaining about a missing tasks `monday_url` column (pre-migration). */
function isMissingMondayUrlColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('monday_url') && (msg.includes('column') || msg.includes('schema cache'))
}

/** Drop the `monday_url` key from a row (used to retry when the column isn't there yet). */
function stripMondayUrl<T extends { monday_url?: unknown }>(row: T): Omit<T, 'monday_url'> {
  const { monday_url: _drop, ...rest } = row
  return rest
}

/** True if a Supabase error is complaining about a missing `edit_log` column (pre-migration). */
function isMissingEditLogColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('edit_log') && (msg.includes('column') || msg.includes('schema cache'))
}

/** Drop the `edit_log` key from a row (used to retry when the column isn't there yet). */
function stripEditLog<T extends { edit_log?: unknown }>(row: T): Omit<T, 'edit_log'> {
  const { edit_log: _drop, ...rest } = row
  return rest
}

/** Shown when a save carries asset links / showcase videos but the DB has no "links" column yet. */
const LINKS_MIGRATION_MSG =
  'Asset lines (FA links, demo videos) need a one-time database update before they can be saved: run supabase/schema.sql (it adds the tasks "links" column), then save again.'

/** True if a Supabase error is complaining about a missing tasks "links" column (pre-migration). */
function isMissingLinksColumn(err: unknown): boolean {
  const msg = ((err as { message?: string } | null)?.message ?? '').toLowerCase()
  return msg.includes('links') && (msg.includes('column') || msg.includes('schema cache'))
}

/**
 * Drop the "links" key to retry pre-migration — but ONLY when it's empty. A save that
 * carries links must fail loudly rather than silently lose them.
 */
function stripLinks<T extends { links?: unknown }>(row: T): Omit<T, 'links'> {
  const l = row.links as { lines?: unknown[] } | null | undefined
  if ((l?.lines?.length ?? 0) > 0) throw new Error(LINKS_MIGRATION_MSG)
  const { links: _drop, ...rest } = row
  return rest
}

/** Restore variant: the old rows are already deleted, so drop links rather than lose the tasks. */
function stripLinksAlways<T extends { links?: unknown }>(row: T): Omit<T, 'links'> {
  const { links: _drop, ...rest } = row
  return rest
}

/**
 * Supabase-backed repository. Active automatically when VITE_SUPABASE_URL
 * and VITE_SUPABASE_ANON_KEY are set. Expects the schema in supabase/schema.sql.
 */
export class SupabaseRepository implements Repository {
  readonly backend = 'supabase' as const
  readonly supportsImages = true

  async uploadImage(blob: Blob, width: number, height: number): Promise<TaskImage> {
    const id = crypto.randomUUID()
    const path = `${id}.webp`
    const sb = getSupabase()
    const { error } = await sb.storage
      .from(IMAGE_BUCKET)
      .upload(path, blob, { contentType: 'image/webp', upsert: false })
    if (error) throw error
    const { data } = sb.storage.from(IMAGE_BUCKET).getPublicUrl(path)
    return { id, url: data.publicUrl, w: width, h: height }
  }

  async deleteImage(id: string): Promise<void> {
    const { error } = await getSupabase().storage.from(IMAGE_BUCKET).remove([`${id}.webp`])
    if (error) throw error
  }

  async listTasks(): Promise<Task[]> {
    const { data, error } = await getSupabase()
      .from('tasks')
      .select('*')
      .order('created_at', { ascending: false })
    if (error) throw error
    return (data ?? []).map(rowToTask)
  }

  async createTask(input: TaskInput, createdBy: string | null = null): Promise<Task> {
    let row: Record<string, unknown> =
      createdBy != null ? { ...taskInputToRow(input), created_by: createdBy } : { ...taskInputToRow(input) }
    let { data, error } = await getSupabase().from('tasks').insert(row).select('*').single()
    // Retry stripping columns the DB hasn't migrated yet, so creation keeps working.
    if (error && isMissingCreatedByColumn(error)) {
      row = stripCreatedBy(row)
      ;({ data, error } = await getSupabase().from('tasks').insert(row).select('*').single())
    }
    if (error && isMissingNoteColumn(error)) {
      row = stripNote(row)
      ;({ data, error } = await getSupabase().from('tasks').insert(row).select('*').single())
    }
    if (error && isMissingImagesColumn(error)) {
      row = stripImages(row)
      ;({ data, error } = await getSupabase().from('tasks').insert(row).select('*').single())
    }
    if (error && isMissingFunctionDataColumn(error)) {
      row = stripFunctionData(row)
      ;({ data, error } = await getSupabase().from('tasks').insert(row).select('*').single())
    }
    if (error && isMissingDraftColumn(error)) {
      row = stripDraft(row)
      ;({ data, error } = await getSupabase().from('tasks').insert(row).select('*').single())
    }
    if (error && isMissingStarredColumn(error)) {
      row = stripStarred(row)
      ;({ data, error } = await getSupabase().from('tasks').insert(row).select('*').single())
    }
    if (error && isMissingMondayUrlColumn(error)) {
      row = stripMondayUrl(row)
      ;({ data, error } = await getSupabase().from('tasks').insert(row).select('*').single())
    }
    if (error && isMissingEditLogColumn(error)) {
      row = stripEditLog(row)
      ;({ data, error } = await getSupabase().from('tasks').insert(row).select('*').single())
    }
    if (error && isMissingLinksColumn(error)) {
      row = stripLinks(row)
      ;({ data, error } = await getSupabase().from('tasks').insert(row).select('*').single())
    }
    if (error) throw error
    return rowToTask(data)
  }

  async createManyTasks(inputs: TaskInput[], createdBy: string | null = null): Promise<Task[]> {
    let rows: Record<string, unknown>[] = inputs.map((input) =>
      createdBy != null ? { ...taskInputToRow(input), created_by: createdBy } : { ...taskInputToRow(input) },
    )
    let { data, error } = await getSupabase().from('tasks').insert(rows).select('*')
    if (error && isMissingCreatedByColumn(error)) {
      rows = rows.map(stripCreatedBy)
      ;({ data, error } = await getSupabase().from('tasks').insert(rows).select('*'))
    }
    if (error && isMissingNoteColumn(error)) {
      rows = rows.map(stripNote)
      ;({ data, error } = await getSupabase().from('tasks').insert(rows).select('*'))
    }
    if (error && isMissingImagesColumn(error)) {
      rows = rows.map(stripImages)
      ;({ data, error } = await getSupabase().from('tasks').insert(rows).select('*'))
    }
    if (error && isMissingFunctionDataColumn(error)) {
      rows = rows.map(stripFunctionData)
      ;({ data, error } = await getSupabase().from('tasks').insert(rows).select('*'))
    }
    if (error && isMissingDraftColumn(error)) {
      rows = rows.map(stripDraft)
      ;({ data, error } = await getSupabase().from('tasks').insert(rows).select('*'))
    }
    if (error && isMissingStarredColumn(error)) {
      rows = rows.map(stripStarred)
      ;({ data, error } = await getSupabase().from('tasks').insert(rows).select('*'))
    }
    if (error && isMissingMondayUrlColumn(error)) {
      rows = rows.map(stripMondayUrl)
      ;({ data, error } = await getSupabase().from('tasks').insert(rows).select('*'))
    }
    if (error && isMissingEditLogColumn(error)) {
      rows = rows.map(stripEditLog)
      ;({ data, error } = await getSupabase().from('tasks').insert(rows).select('*'))
    }
    if (error && isMissingLinksColumn(error)) {
      rows = rows.map(stripLinks)
      ;({ data, error } = await getSupabase().from('tasks').insert(rows).select('*'))
    }
    if (error) throw error
    return (data ?? []).map(rowToTask)
  }

  async updateTask(id: string, input: TaskInput): Promise<Task> {
    let row: Record<string, unknown> = { ...taskInputToRow(input), updated_at: new Date().toISOString() }
    let { data, error } = await getSupabase().from('tasks').update(row).eq('id', id).select('*').single()
    if (error && isMissingNoteColumn(error)) {
      row = stripNote(row)
      ;({ data, error } = await getSupabase().from('tasks').update(row).eq('id', id).select('*').single())
    }
    if (error && isMissingImagesColumn(error)) {
      row = stripImages(row)
      ;({ data, error } = await getSupabase().from('tasks').update(row).eq('id', id).select('*').single())
    }
    if (error && isMissingFunctionDataColumn(error)) {
      row = stripFunctionData(row)
      ;({ data, error } = await getSupabase().from('tasks').update(row).eq('id', id).select('*').single())
    }
    if (error && isMissingDraftColumn(error)) {
      row = stripDraft(row)
      ;({ data, error } = await getSupabase().from('tasks').update(row).eq('id', id).select('*').single())
    }
    if (error && isMissingStarredColumn(error)) {
      row = stripStarred(row)
      ;({ data, error } = await getSupabase().from('tasks').update(row).eq('id', id).select('*').single())
    }
    if (error && isMissingMondayUrlColumn(error)) {
      row = stripMondayUrl(row)
      ;({ data, error } = await getSupabase().from('tasks').update(row).eq('id', id).select('*').single())
    }
    if (error && isMissingEditLogColumn(error)) {
      row = stripEditLog(row)
      ;({ data, error } = await getSupabase().from('tasks').update(row).eq('id', id).select('*').single())
    }
    if (error && isMissingLinksColumn(error)) {
      row = stripLinks(row)
      ;({ data, error } = await getSupabase().from('tasks').update(row).eq('id', id).select('*').single())
    }
    if (error) throw error
    return rowToTask(data)
  }

  async deleteTask(id: string): Promise<void> {
    const { error } = await getSupabase().from('tasks').delete().eq('id', id)
    if (error) throw error
  }

  async deleteAllTasks(): Promise<void> {
    // supabase-js requires a filter on delete; match every row.
    const { error } = await getSupabase()
      .from('tasks')
      .delete()
      .gte('created_at', '1970-01-01T00:00:00Z')
    if (error) throw error
  }

  async restoreTasks(tasks: Task[]): Promise<void> {
    const sb = getSupabase()
    const { error: delErr } = await sb.from('tasks').delete().gte('created_at', '1970-01-01T00:00:00Z')
    if (delErr) throw delErr
    if (tasks.length === 0) return
    let rows: Record<string, unknown>[] = tasks.map((t) => ({ ...taskToRow(t) }))
    let { error } = await sb.from('tasks').insert(rows)
    if (error && isMissingFunctionDataColumn(error)) {
      rows = rows.map(stripFunctionData)
      ;({ error } = await sb.from('tasks').insert(rows))
    }
    if (error && isMissingDraftColumn(error)) {
      rows = rows.map(stripDraft)
      ;({ error } = await sb.from('tasks').insert(rows))
    }
    if (error && isMissingStarredColumn(error)) {
      rows = rows.map(stripStarred)
      ;({ error } = await sb.from('tasks').insert(rows))
    }
    if (error && isMissingLinksColumn(error)) {
      rows = rows.map(stripLinksAlways)
      ;({ error } = await sb.from('tasks').insert(rows))
    }
    if (error) throw error
  }

  subscribe(onChange: () => void): () => void {
    const channel = getSupabase()
      .channel('public:tasks')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, () => onChange())
      .subscribe()
    return () => {
      void getSupabase().removeChannel(channel)
    }
  }

  subscribeSettings(onChange: () => void): () => void {
    const channel = getSupabase()
      .channel('public:settings')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, () => onChange())
      .subscribe()
    return () => {
      void getSupabase().removeChannel(channel)
    }
  }

  async getTask(id: string): Promise<Task | null> {
    const { data, error } = await getSupabase().from('tasks').select('*').eq('id', id).maybeSingle()
    if (error) throw error
    return data ? rowToTask(data) : null
  }

  async getAssetBoard(taskId: string): Promise<AssetBoard | null> {
    const { data, error } = await getSupabase()
      .from('task_asset_lines')
      .select('board')
      .eq('task_id', taskId)
      .maybeSingle()
    if (error) throw isMissingRelation(error) ? new AssetLinesNotSetUpError() : error
    return data ? normalizeBoard(data.board) : null
  }

  async saveAssetBoardIf(taskId: string, board: AssetBoard, expectedRev: number | null): Promise<boolean> {
    const sb = getSupabase()
    const updated_at = new Date().toISOString()
    if (expectedRev === null) {
      // First save for this task: a plain insert; a duplicate key means someone beat us.
      const { error } = await sb.from('task_asset_lines').insert({ task_id: taskId, board, updated_at })
      if (!error) return true
      if (error.code === '23505') return false
      throw isMissingRelation(error) ? new AssetLinesNotSetUpError() : error
    }
    const { data, error } = await sb
      .from('task_asset_lines')
      .update({ board, updated_at })
      .eq('task_id', taskId)
      .eq('board->>rev', String(expectedRev))
      .select('task_id')
    if (error) throw isMissingRelation(error) ? new AssetLinesNotSetUpError() : error
    return (data?.length ?? 0) > 0
  }

  async listAssetBoards(): Promise<Record<string, AssetBoard>> {
    const out: Record<string, AssetBoard> = {}
    const PAGE = 1000
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await getSupabase()
        .from('task_asset_lines')
        .select('task_id, board')
        .order('task_id')
        .range(from, from + PAGE - 1)
      if (error) {
        if (isMissingRelation(error)) return out
        throw error
      }
      for (const r of data ?? []) out[(r as { task_id: string }).task_id] = normalizeBoard((r as { board: unknown }).board)
      if (!data || data.length < PAGE) return out
    }
  }

  async putAssetBoards(boards: Record<string, AssetBoard>): Promise<void> {
    const rows = Object.entries(boards).map(([task_id, board]) => ({ task_id, board, updated_at: new Date().toISOString() }))
    if (!rows.length) return
    const { error } = await getSupabase().from('task_asset_lines').upsert(rows)
    if (error && !isMissingRelation(error)) throw error
  }

  subscribeAssetBoard(taskId: string, onChange: (board: AssetBoard | null) => void): () => void {
    const channel = getSupabase()
      .channel(`public:task_asset_lines:${taskId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'task_asset_lines', filter: `task_id=eq.${taskId}` },
        (payload) => {
          const row = payload.new as { board?: unknown } | null
          onChange(row && 'board' in row ? normalizeBoard(row.board) : null)
        },
      )
      .subscribe()
    return () => {
      void getSupabase().removeChannel(channel)
    }
  }

  async renameValue(
    field: 'squad' | 'campaign' | 'types' | 'people' | 'assetBreakdown' | 'functionData',
    oldValue: string,
    newValue: string,
  ): Promise<void> {
    const sb = getSupabase()

    if (field === 'squad' || field === 'campaign') {
      const { error } = await sb
        .from('tasks')
        // NB: deliberately no `updated_at` — a Settings rename is maintenance,
        // not a task edit, so it must not reorder the task list's "No." column.
        .update({ [field]: newValue })
        .eq(field, oldValue)
      if (error) throw error
      return
    }

    if (field === 'functionData') {
      // Rename a FUNCTION: rewrite the per-function map key on every task that
      // has one. Pre-migration DBs have no function_data column — nothing to do.
      const { data, error } = await sb.from('tasks').select('id, function_data')
      if (error) {
        if (isMissingFunctionDataColumn(error)) return
        throw error
      }
      await Promise.all(
        (data ?? [])
          .map((row) => {
            const fd = normalizeFunctionData((row as { function_data: unknown }).function_data)
            const next = fd ? renameFunctionKey(fd, oldValue, newValue) : null
            if (!next) return null
            return sb
              .from('tasks')
              .update({ function_data: next }) // no updated_at — maintenance, not an edit
              .eq('id', (row as { id: string }).id)
              .then(({ error: e }) => {
                if (e) throw e
              })
          })
          .filter((p): p is Promise<void> => p !== null),
      )
      return
    }

    if (field === 'assetBreakdown') {
      // JSONB column: fetch every task and rename any key that resolves to
      // oldValue (matches both legacy fixed keys like "html5" and name keys).
      // Nested per-function breakdowns follow the rename in the same write.
      let { data, error } = await sb.from('tasks').select('id, asset_breakdown, function_data')
      if (error && isMissingFunctionDataColumn(error)) {
        ;({ data, error } = await sb.from('tasks').select('id, asset_breakdown'))
      }
      if (error) throw error
      await Promise.all(
        (data ?? [])
          .map((row) => {
            const raw = (row as { asset_breakdown: Record<string, number> | null }).asset_breakdown
            const fd = normalizeFunctionData((row as { function_data?: unknown }).function_data)
            const nextFd = fd ? renameAssetTypeInFunctionData(fd, oldValue, newValue) : null
            const keys = raw
              ? Object.keys(raw).filter((k) => canonicalAssetName(k) === oldValue && k !== newValue)
              : []
            if (keys.length === 0 && !nextFd) return null
            const b: Record<string, number> = { ...(raw ?? {}) }
            for (const k of keys) {
              b[newValue] = (b[newValue] ?? 0) + (b[k] ?? 0)
              delete b[k]
            }
            // no updated_at — maintenance, not an edit
            const patch: Record<string, unknown> = { asset_breakdown: b }
            if (nextFd) patch.function_data = nextFd
            return sb
              .from('tasks')
              .update(patch)
              .eq('id', (row as { id: string }).id)
              .then(({ error: e }) => {
                if (e) throw e
              })
          })
          .filter((p): p is Promise<void> => p !== null),
      )
      return
    }

    // Array columns (types/people): fetch every row and rewrite matches. Work
    // types also live inside function_data entries, so 'types' scans all rows
    // (not just `.contains` hits) to catch nested-only occurrences.
    let { data, error } = await sb.from('tasks').select('id, types, people, function_data')
    if (error && isMissingFunctionDataColumn(error)) {
      ;({ data, error } = await sb.from('tasks').select('id, types, people'))
    }
    if (error) throw error

    await Promise.all(
      (data ?? [])
        .map((row) => {
          const arr = ((row as Record<string, unknown>)[field] as string[] | null) ?? []
          const fd =
            field === 'types'
              ? normalizeFunctionData((row as { function_data?: unknown }).function_data)
              : null
          const nextFd = fd ? renameWorkTypeInFunctionData(fd, oldValue, newValue) : null
          if (!arr.includes(oldValue) && !nextFd) return null
          const nextArr = Array.from(new Set(arr.map((v) => (v === oldValue ? newValue : v))))
          // no updated_at — maintenance, not an edit
          const patch: Record<string, unknown> = { [field]: nextArr }
          if (nextFd) patch.function_data = nextFd
          return sb
            .from('tasks')
            .update(patch)
            .eq('id', (row as { id: string }).id)
            .then(({ error: e }) => {
              if (e) throw e
            })
        })
        .filter((p): p is Promise<void> => p !== null),
    )
  }

  async getSettings(): Promise<AppSettings> {
    const { data, error } = await getSupabase()
      .from('settings')
      .select('*')
      .eq('id', SETTINGS_ID)
      .maybeSingle()
    if (error) throw error
    if (!data) return DEFAULT_SETTINGS
    return {
      squads: data.squads ?? DEFAULT_SETTINGS.squads,
      campaigns: data.campaigns ?? DEFAULT_SETTINGS.campaigns,
      types: data.types ?? DEFAULT_SETTINGS.types,
      people: data.people ?? DEFAULT_SETTINGS.people,
      assetTypes: data.asset_types ?? DEFAULT_SETTINGS.assetTypes,
      assetRates: normalizeAssetRates(data.asset_rates),
      assetRatesLog: normalizeRateLog(data.asset_rates_log),
      sizeDurations: normalizeSizeDurations(data.size_durations),
      allowRemoveUsed: data.allow_remove_used ?? DEFAULT_SETTINGS.allowRemoveUsed,
      peopleMondayIds: data.people_monday ?? DEFAULT_SETTINGS.peopleMondayIds,
      functions: normalizeFunctions(
        data.functions,
        data.types ?? DEFAULT_SETTINGS.types,
        data.asset_types ?? DEFAULT_SETTINGS.assetTypes,
      ),
      mondayBoardIds: normalizeMondayBoards(data.monday_boards),
      mondayBoardNames: data.monday_board_names ?? DEFAULT_SETTINGS.mondayBoardNames,
      squadKeywords: normalizeKeywordMap(data.squad_keywords),
      campaignKeywords: normalizeKeywordMap(data.campaign_keywords),
      chartGroups: normalizeChartGroups(data.chart_groups),
      customHolidays: normalizeCustomHolidays(data.custom_holidays),
      videoCategories: normalizeVideoCategories(data.video_categories),
      videoHub: normalizeVideoHubPrefs(data.video_hub),
      hubVideos: normalizeHubVideos(data.hub_videos),
      publications: normalizeStandalonePublications(data.publications),
      publicationView: normalizePublicationView(data.publication_view),
    }
  }

  async saveSettings(settings: AppSettings): Promise<AppSettings> {
    const base = {
      id: SETTINGS_ID,
      campaigns: settings.campaigns,
      types: settings.types,
      people: settings.people,
      asset_types: settings.assetTypes,
      updated_at: new Date().toISOString(),
    }
    const upsert = (payload: Record<string, unknown>) =>
      getSupabase().from('settings').upsert(payload).select('*').single()

    let payload: Record<string, unknown> = {
      ...base,
      squads: settings.squads,
      size_durations: settings.sizeDurations,
      allow_remove_used: settings.allowRemoveUsed,
      people_monday: settings.peopleMondayIds,
      functions: settings.functions,
      monday_boards: settings.mondayBoardIds,
      monday_board_names: settings.mondayBoardNames,
      squad_keywords: settings.squadKeywords,
      campaign_keywords: settings.campaignKeywords,
      chart_groups: settings.chartGroups,
      asset_rates: settings.assetRates,
      asset_rates_log: settings.assetRatesLog ?? [],
      custom_holidays: settings.customHolidays ?? [],
      video_categories: settings.videoCategories ?? [],
      video_hub: settings.videoHub ?? DEFAULT_SETTINGS.videoHub,
      hub_videos: settings.hubVideos ?? [],
      publications: settings.publications ?? [],
      publication_view: settings.publicationView ?? DEFAULT_SETTINGS.publicationView,
    }
    let { data, error } = await upsert(payload)
    if (error && isMissingPublicationViewColumn(error)) {
      delete payload.publication_view
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingPublicationsColumn(error)) {
      delete payload.publications
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingHubVideosColumn(error)) {
      delete payload.hub_videos
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingVideoHubColumn(error)) {
      delete payload.video_hub
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingVideoCategoriesColumn(error)) {
      delete payload.video_categories
      ;({ data, error } = await upsert(payload))
    }
    // Retry dropping columns the DB hasn't migrated yet, so the rest still saves.
    if (error && isMissingCustomHolidaysColumn(error)) {
      delete payload.custom_holidays
      ;({ data, error } = await upsert(payload))
    }
    // Retry dropping columns the DB hasn't migrated yet, so the rest still saves.
    if (error && isMissingBoardNamesColumn(error)) {
      delete payload.monday_board_names
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingKeywordsColumn(error)) {
      delete payload.squad_keywords
      delete payload.campaign_keywords
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingChartGroupsColumn(error)) {
      delete payload.chart_groups
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingRateLogColumn(error)) {
      delete payload.asset_rates_log
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingAssetRatesColumn(error)) {
      delete payload.asset_rates
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingMondayBoardsColumn(error)) {
      delete payload.monday_boards
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingFunctionsColumn(error)) {
      delete payload.functions
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingPeopleMondayColumn(error)) {
      delete payload.people_monday
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingAllowRemoveColumn(error)) {
      delete payload.allow_remove_used
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingSizeDurationsColumn(error)) {
      delete payload.size_durations
      ;({ data, error } = await upsert(payload))
    }
    if (error && isMissingSquadsColumn(error)) {
      delete payload.squads
      ;({ data, error } = await upsert(payload))
    }
    if (error) throw error
    return {
      squads: data.squads ?? settings.squads,
      campaigns: data.campaigns,
      types: data.types,
      people: data.people,
      assetTypes: data.asset_types ?? settings.assetTypes,
      assetRates: data.asset_rates ? normalizeAssetRates(data.asset_rates) : settings.assetRates,
      sizeDurations: normalizeSizeDurations(data.size_durations ?? settings.sizeDurations),
      allowRemoveUsed: data.allow_remove_used ?? settings.allowRemoveUsed,
      peopleMondayIds: data.people_monday ?? settings.peopleMondayIds,
      // Falls back to what was just saved when the column hasn't been migrated yet,
      // so a team holiday added before `custom_holidays` exists stays on screen.
      customHolidays: data.custom_holidays ? normalizeCustomHolidays(data.custom_holidays) : settings.customHolidays,
      functions: data.functions
        ? normalizeFunctions(data.functions, data.types ?? settings.types, data.asset_types ?? settings.assetTypes)
        : settings.functions,
      mondayBoardIds: data.monday_boards ? normalizeMondayBoards(data.monday_boards) : settings.mondayBoardIds,
      mondayBoardNames: data.monday_board_names ?? settings.mondayBoardNames,
      squadKeywords: data.squad_keywords ? normalizeKeywordMap(data.squad_keywords) : settings.squadKeywords,
      campaignKeywords: data.campaign_keywords
        ? normalizeKeywordMap(data.campaign_keywords)
        : settings.campaignKeywords,
      chartGroups: data.chart_groups ? normalizeChartGroups(data.chart_groups) : settings.chartGroups,
      videoCategories: data.video_categories ? normalizeVideoCategories(data.video_categories) : settings.videoCategories,
      videoHub: data.video_hub ? normalizeVideoHubPrefs(data.video_hub) : settings.videoHub,
      hubVideos: data.hub_videos ? normalizeHubVideos(data.hub_videos) : settings.hubVideos,
      publications: data.publications ? normalizeStandalonePublications(data.publications) : settings.publications,
      publicationView: data.publication_view ? normalizePublicationView(data.publication_view) : settings.publicationView,
    }
  }

  // ── Year snapshots ────────────────────────────────────────────
  async listSnapshots(): Promise<SnapshotMeta[]> {
    const { data, error } = await getSupabase()
      .from('snapshots')
      .select('*')
      .order('created_at', { ascending: false })
    if (error) {
      if (isMissingRelation(error)) return [] // not migrated yet — show an empty list
      throw error
    }
    return (data ?? []).map((r) => snapshotRowToMeta(r as SnapshotRow))
  }

  async saveSnapshot(payload: SnapshotPayload): Promise<SnapshotMeta> {
    const sb = getSupabase()
    const { meta } = payload
    const path = `${meta.id}.json`
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' })
    const { error: upErr } = await sb.storage
      .from(SNAPSHOT_BUCKET)
      .upload(path, blob, { contentType: 'application/json', upsert: true })
    if (upErr) throw new Error(isMissingRelation(upErr) ? SNAPSHOT_SETUP_MSG : upErr.message)
    const row = metaToSnapshotRow(meta, path)
    let { data, error } = await sb.from('snapshots').insert(row).select('*').single()
    // Retry without `years` if that column hasn't been migrated yet (still stored
    // in the payload JSON, so nothing is lost — the list just shows the rep. year).
    if (error && isMissingSnapshotYearsColumn(error)) {
      const { years: _drop, ...rest } = row
      ;({ data, error } = await sb.from('snapshots').insert(rest).select('*').single())
    }
    if (error) {
      // Roll back the orphaned blob if the metadata insert fails.
      await sb.storage.from(SNAPSHOT_BUCKET).remove([path])
      throw new Error(isMissingRelation(error) ? SNAPSHOT_SETUP_MSG : error.message)
    }
    return snapshotRowToMeta(data as SnapshotRow)
  }

  async loadSnapshot(id: string): Promise<SnapshotPayload> {
    const sb = getSupabase()
    const { data: row, error: rowErr } = await sb
      .from('snapshots')
      .select('storage_path')
      .eq('id', id)
      .single()
    if (rowErr) throw rowErr
    const path = (row as { storage_path: string }).storage_path
    const { data: blob, error } = await sb.storage.from(SNAPSHOT_BUCKET).download(path)
    if (error) throw error
    return JSON.parse(await blob.text()) as SnapshotPayload
  }

  async deleteSnapshot(id: string): Promise<void> {
    const sb = getSupabase()
    const { data: row } = await sb.from('snapshots').select('storage_path').eq('id', id).maybeSingle()
    const path = (row as { storage_path?: string } | null)?.storage_path ?? `${id}.json`
    await sb.storage.from(SNAPSHOT_BUCKET).remove([path])
    const { error } = await sb.from('snapshots').delete().eq('id', id)
    if (error) throw error
  }

}
