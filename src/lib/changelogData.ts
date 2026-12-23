/**
 * Changelog DATA — pure, dependency-free so it can be imported both by the app
 * (via lib/changelog.ts) and by vite.config.ts, which embeds it into the
 * `version.json` the update-check polls (see UpdateNotice).
 *
 * To cut a release: bump `version` in package.json, then PREPEND a new entry
 * here (newest first). Keep the top entry's `version` equal to package.json.
 */

export type ChangeKind = 'new' | 'improved' | 'fixed'

export interface ReleaseNote {
  kind: ChangeKind
  text: string
}

export interface Release {
  version: string
  /** ISO date (yyyy-mm-dd). Omitted for the initial release. */
  date?: string
  /** Optional short headline. */
  title?: string
  notes: ReleaseNote[]
}

/** Newest first. The first entry should match APP_VERSION. */
export const CHANGELOG: Release[] = [
  {
    version: '0.35.2',
    date: '2026-12-23',
    title: 'Steadier workload chart',
    notes: [
      { kind: 'fixed', text: 'Hovering a dot on the workload chart no longer pushes the chart down, so the task you point at is the one you see.' },
      { kind: 'improved', text: 'The hovered task’s name has more room, and drops to its own line when it doesn’t fit beside the title.' },
    ],
  },
  {
    version: '0.35.1',
    date: '2026-12-21',
    notes: [
      { kind: 'fixed', text: 'Task List search → Enter → New task now looks the name up on monday.com first and lists the matches (a single exact match still auto-fills).' },
    ],
  },
  {
    version: '0.35.0',
    date: '2026-12-21',
    title: 'Edit any video in one pop-up; cleaner task details',
    notes: [
      { kind: 'new', text: 'Edit on any video (VideoView, its full view, VideoView settings) opens that video’s own edit pop-up — title, types, versions, description, FA link and date — even for videos on a task. “Open task” is still a click away.' },
      { kind: 'improved', text: 'A task’s Assets: each video is just its thumbnail, title and types — click it to edit in the same pop-up (changes save with the task’s assets).' },
      { kind: 'improved', text: 'Task details redesigned: a quiet code · squad · half · size line, the name, then dates / campaign / people, the workload total with a split bar, and each function’s work and assets as clear separate rows. Assets have their own tab.' },
      { kind: 'improved', text: 'VideoView: long descriptions show about eight lines and fade — “Show more” opens the rest. The edit pop-up shows YouTube’s description as a guide, with “Edit YouTube’s” / “Use YouTube’s instead”.' },
    ],
  },
  {
    version: '0.34.1',
    date: '2026-12-21',
    notes: [
      {
        kind: 'improved',
        text: 'Task Assets: a video’s description is one tidy button (“YouTube description” / “Own description”) that opens a roomy editor — YouTube’s text shown as a guide, “Edit YouTube’s” to start from it, “Use YouTube’s” to go back.',
      },
    ],
  },
  {
    version: '0.34.0',
    date: '2026-12-21',
    title: 'Real VideoView videos; own descriptions',
    notes: [
      {
        kind: 'new',
        text: 'VideoView shows the real videos from the Production Team sheet (the placeholders are gone; the GCMC showreel stays), each on its task with its final artwork link.',
      },
      {
        kind: 'new',
        text: 'A video shows YouTube’s own description unless it has one of its own: add or edit it in a task’s Assets (“Own description”) or a VideoView video’s edit panel. Clear it to go back to YouTube’s.',
      },
      {
        kind: 'improved',
        text: 'VideoView no longer shows a task’s internal note as a video’s description.',
      },
    ],
  },
  {
    version: '0.33.1',
    date: '2026-12-14',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView settings → All videos: Specs is one compact line (“▶ 16:9 · 9:16 · 15s”) — click it to change the other versions.',
      },
    ],
  },
  {
    version: '0.33.0',
    date: '2026-12-14',
    notes: [
      {
        kind: 'new',
        text: 'VideoView settings → All videos: click a video’s Source to move it to another task (search by code, name or campaign) or off tasks into VideoView’s own videos. It keeps its categories, specs, date and shape.',
      },
      {
        kind: 'improved',
        text: 'Video sizes now include the video itself: its own size comes first with a small ▶, then the other versions in the FA folder — in the list, the full view and the size filters (a vertical video now matches “9:16”).',
      },
    ],
  },
  {
    version: '0.32.9',
    date: '2026-12-14',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView settings → All videos: clicking a video’s name opens its edit panel (a task video: its task’s Assets), and videos with no other versions show “—” under Specs.',
      },
    ],
  },
  {
    version: '0.32.8',
    date: '2026-12-14',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView settings → All videos: click a video’s title, categories, specs, final-artwork link or upload date to change it right in the list — it saves straight away (on its task for task videos). The Cover column now sits after Specs.',
      },
      {
        kind: 'fixed',
        text: 'Changing only a video’s title or upload date now counts as a change to its task (it was skipped before).',
      },
    ],
  },
  {
    version: '0.32.7',
    date: '2026-12-11',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView: only landscape videos can be featured on Home’s cover. In VideoView settings, vertical and square videos have their cover tick greyed out, with a note saying why.',
      },
    ],
  },
  {
    version: '0.32.6',
    date: '2026-12-11',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView: hovering a vertical (or any non-16:9) video plays it whole in the middle of its card or pop-up, with a blurred copy of the picture around it — the card keeps its shape.',
      },
    ],
  },
  {
    version: '0.32.5',
    date: '2026-12-11',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView: back to the previous layout for now — Home’s rows and 16:9 cards with titles underneath. Videos still play in a player shaped exactly like them, with no black bars.',
      },
    ],
  },
  {
    version: '0.32.4',
    date: '2026-12-11',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView: bigger video tiles, with some shown extra large across two columns for variety.',
      },
    ],
  },
  {
    version: '0.32.3',
    date: '2026-12-11',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView: Home mixes its videos in a fresh order each visit, and every video has a small caption right under it (title, category and date) — with more space before the next video, so it’s clear which is which.',
      },
    ],
  },
  {
    version: '0.32.2',
    date: '2026-12-11',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView Home: no more sideways rows — under the cover, every video shows at once in the same masonry grid, newest first.',
      },
    ],
  },
  {
    version: '0.32.1',
    date: '2026-12-11',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView Home: the rows show every video at its own shape too — the same height, side by side, with the title and date on hover.',
      },
    ],
  },
  {
    version: '0.32.0',
    date: '2026-12-11',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView: a category, a search or filters now show the videos as a masonry grid — every video at its own shape (wide, tall, square…), packed into balanced columns with no gaps. The title and date appear when you hover (phones keep a short caption).',
      },
    ],
  },
  {
    version: '0.31.0',
    date: '2026-12-11',
    title: 'No more black bars',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView: every video plays in a player shaped exactly like it — 16:9, 9:16, 1:1, 6:5 or anything else — with its details right beside it; the cover, hover previews and stills fill their space without black bars.',
      },
      {
        kind: 'new',
        text: 'Videos now know their exact proportions (from the official YouTube Data API), including Square. VideoView settings → All videos → Shape shows them (e.g. “Landscape 6:5”).',
      },
    ],
  },
  {
    version: '0.30.5',
    date: '2026-12-11',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView: a vertical video’s full view now plays in a 9:16 player with its details right beside it — no black sides.',
      },
    ],
  },
  {
    version: '0.30.4',
    date: '2026-12-11',
    notes: [
      {
        kind: 'new',
        text: 'Videos now know their shape: when a video is added, YouTube (or Vimeo) is asked whether it’s vertical or landscape, and it’s kept with the video. Older videos are looked up automatically. VideoView settings → All videos has a “Shape” column (off until switched on).',
      },
    ],
  },
  {
    version: '0.30.3',
    date: '2026-12-07',
    notes: [
      {
        kind: 'improved',
        text: 'Task editor: Details and Assets are now two tabs at the top (everywhere the editor opens — dashboard, Task List, New task, VideoView and PublicationShelf). The editor keeps its size and place when you switch.',
      },
    ],
  },
  {
    version: '0.30.2',
    date: '2026-12-07',
    notes: [
      {
        kind: 'improved',
        text: 'Insights: cleaner numbers — visitors up top, then visits, page views, average visit and total time on a hairline grid, each with its change against the period before; countries and pages as compact tables.',
      },
    ],
  },
  {
    version: '0.30.1',
    date: '2026-12-07',
    notes: [
      {
        kind: 'improved',
        text: 'PublicationView is now called PublicationShelf (same address, /publications — links already shared still work).',
      },
    ],
  },
  {
    version: '0.30.0',
    date: '2026-12-07',
    title: 'Insights',
    notes: [
      {
        kind: 'new',
        text: 'Settings → Insights: who visits the dashboard, VideoView and PublicationView — on a big world map you can drag round, with visitors, visits, page views, time per visit, top countries, top videos / publications / pages and a daily trend, each compared with the period before. Look at all three together or one at a time.',
      },
      {
        kind: 'new',
        text: 'Anonymous view tracking on the live site: a random id per browser, city-level location (about 10 km) — no names or IP addresses. Browsers set to “do not track” aren’t counted; the team’s own visits can be left out.',
      },
      {
        kind: 'improved',
        text: 'PublicationView: the hovered cover grows a little, and the page title no longer flashes the default before loading.',
      },
    ],
  },
  {
    version: '0.29.2',
    date: '2026-12-07',
    notes: [
      {
        kind: 'improved',
        text: 'PublicationView reader: signed in, “Edit details” (in place of “Open in new tab”) edits the publication where it lives — on its task’s Assets, or its own form for one added in PublicationView — like VideoView’s edit.',
      },
      {
        kind: 'new',
        text: 'Links to PublicationView now show their own preview picture (in Teams, Slack, email…), like VideoView’s and the dashboard’s.',
      },
    ],
  },
  {
    version: '0.29.1',
    date: '2026-12-07',
    notes: [
      {
        kind: 'new',
        text: 'Settings → PublicationView: the same settings as PublicationView’s own Settings page (title and description, categories, publications, storage), right in the dashboard.',
      },
      {
        kind: 'improved',
        text: 'PublicationView: the background RMIT pixel is gone.',
      },
    ],
  },
  {
    version: '0.29.0',
    date: '2026-12-07',
    title: 'PublicationView, for real',
    notes: [
      {
        kind: 'new',
        text: 'PublicationView’s new home: a curved row of covers that drifts on its own, slows in as the page opens, follows a drag and coasts. Hover a cover to see its title and description; click to read it. “View all publications” shows every cover in a grid.',
      },
      {
        kind: 'new',
        text: 'PublicationView search (under the description; “/” jumps to it): finds publications by title, description, audience, year, category, language or task.',
      },
      {
        kind: 'new',
        text: 'Upload PDFs from a task’s Assets tab or from PublicationView Settings — the cover is made in the browser. PublicationView Settings also manages categories, the page’s title and description, and cleans up unused files.',
      },
      {
        kind: 'improved',
        text: 'VideoView and PublicationView each remember their own light / dark choice (VideoView dark, PublicationView light until you pick).',
      },
      {
        kind: 'improved',
        text: 'VideoView search also looks in video descriptions.',
      },
    ],
  },
  {
    version: '0.28.0',
    date: '2026-12-07',
    notes: [
      {
        kind: 'new',
        text: 'Tasks can hold publications (PDFs): a task’s asset line with PDFs is a publication, each PDF a language version. Edit languages, the default, description, year, audience and other languages kept in the FA folder in the task’s Assets.',
      },
      {
        kind: 'new',
        text: 'PublicationView: publications come from their tasks; a reader opens each one beside its details, languages, FA folder and the task it belongs to.',
      },
      {
        kind: 'improved',
        text: 'The sidebar’s book is now PublicationView (Help moved to Settings); VideoView and PublicationView open in a new tab.',
      },
    ],
  },
  {
    version: '0.27.0',
    date: '2026-12-07',
    notes: [
      {
        kind: 'new',
        text: 'GCMC PublicationView (draft) at /publications: the team’s guides and course guides with their covers, a language picker where a guide has several versions, and Open / Download for each PDF. Files are hosted on Cloudflare R2.',
      },
    ],
  },
  {
    version: '0.26.1',
    date: '2026-12-05',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView: Home’s cover videos start at a random point each time (past the intro, well before the end) instead of always from the beginning.',
      },
    ],
  },
  {
    version: '0.26.0',
    date: '2026-12-05',
    notes: [
      {
        kind: 'new',
        text: 'VideoView settings → All videos: a Cover tick on each video picks which ones Home’s cover can show. All are ticked by default (new ones too); at least 3 stay ticked, and with 3 or fewer videos every one is a cover.',
      },
    ],
  },
  {
    version: '0.25.1',
    date: '2026-12-04',
    notes: [
      {
        kind: 'new',
        text: 'VideoView filters: Other sizes and Other lengths — find videos by the versions kept in their FA folder.',
      },
    ],
  },
  {
    version: '0.25.0',
    date: '2026-12-04',
    notes: [
      {
        kind: 'new',
        text: 'VideoView: an ambient glow around the full-view player — the video’s colours, softly blurred past the frame’s edges (from its YouTube stills, slowly changing).',
      },
    ],
  },
  {
    version: '0.24.2',
    date: '2026-12-04',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView sidebar: filters open down the sidebar in place of the list (computers), without Squad and People; the selected item is RMIT-red text instead of a pill; calmer spacing and sizing.',
      },
    ],
  },
  {
    version: '0.24.1',
    date: '2026-12-04',
    notes: [
      {
        kind: 'fixed',
        text: 'VideoView: scrolling over a hover pop-up scrolls the page (or the row, sideways) instead of being blocked; the pop-up fades away.',
      },
    ],
  },
  {
    version: '0.24.0',
    date: '2026-12-04',
    notes: [
      {
        kind: 'new',
        text: 'VideoView: the Home cover moves on by itself — Settings → VideoView → Cover rotation (seconds; 0 = off). The next video loads first and crossfades in, so there’s no wait; it pauses while the cover is hovered or has its sound on.',
      },
      {
        kind: 'improved',
        text: 'VideoView: the sidebar search just says “Search <category>” (no chip); Recently watched drops its play arrows.',
      },
    ],
  },
  {
    version: '0.23.0',
    date: '2026-12-04',
    notes: [
      {
        kind: 'new',
        text: 'VideoView: an immersive cover on Home (computers) — the featured video fills the top of the page and fades into it, with quieter featured arrows. The cover shows only on Home, not on a category, time span or search.',
      },
      {
        kind: 'new',
        text: 'VideoView: hover a video for a pop-up player with its details (Watch, FA folder, task, edit / remove). Settings → VideoView → Hover preview: Pop-up (with a delay you set) or In card.',
      },
      {
        kind: 'new',
        text: 'Settings → VideoView: Thumbnail size (Small / Medium / Large) for VideoView’s rows and grids.',
      },
      {
        kind: 'improved',
        text: 'VideoView: search sits in the sidebar under the logo; advanced search opens over the page without moving it; “All” is now “Home”; Category / Time is the list’s heading.',
      },
      {
        kind: 'new',
        text: 'A footer on the dashboard and VideoView: “Global Content Marketing & Creative (GCMC)” · “Copyright © 2026 RMIT University”.',
      },
      {
        kind: 'new',
        text: 'Task assets: an “Add video” tile after a line’s videos.',
      },
    ],
  },
  {
    version: '0.22.1',
    date: '2026-12-04',
    notes: [
      {
        kind: 'improved',
        text: 'Final artwork links name the SharePoint folder (“[CP] Melbourne”, “Design2026 · Documents”) instead of “AllItems.aspx”.',
      },
      {
        kind: 'improved',
        text: 'Settings → VideoView: Specs (sizes + lengths) and Categories side by side, with bigger chips.',
      },
    ],
  },
  {
    version: '0.22.0',
    date: '2026-12-04',
    notes: [
      {
        kind: 'new',
        text: 'Video specs: a video can list the other sizes and lengths kept in its FA folder (not uploaded). Pick them when adding or editing a video; VideoView shows them in its list (Specs) and in each video’s details.',
      },
      {
        kind: 'new',
        text: 'Settings → VideoView: “Available specs” — the size and length presets videos pick from (16:9, 9:16, 1:1, 4:5 · 6s, 15s, 30s, 60s, Full length to start).',
      },
    ],
  },
  {
    version: '0.21.0',
    date: '2026-12-04',
    notes: [
      {
        kind: 'new',
        text: 'VideoView advanced search: the filter icon in the search bar narrows by category, campaign, squad, people, upload date, FA link and source. Search results no longer show the cover video.',
      },
      {
        kind: 'new',
        text: 'Task List right-click: Add asset ▸ Add image (opens the Assets panel on a new line with the file picker) or Add video (quick add, ready for the link).',
      },
      {
        kind: 'improved',
        text: 'Link fields (FA and video links) have a × to clear them quickly — in Quick add, the Assets panel and VideoView.',
      },
    ],
  },
  {
    version: '0.20.3',
    date: '2026-12-04',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView Settings: “Add external videos” is a button in the header that opens a pop-up; every video in the list can be edited or removed, and the list is wider and roomier.',
      },
    ],
  },
  {
    version: '0.20.2',
    date: '2026-12-04',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView: the “Back to dashboard” button is gone from its menu and the phone bar.',
      },
    ],
  },
  {
    version: '0.20.1',
    date: '2026-12-04',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView (signed in): Edit and Remove are also at the bottom of a video’s full view.',
      },
    ],
  },
  {
    version: '0.20.0',
    date: '2026-12-04',
    notes: [
      {
        kind: 'new',
        text: 'VideoView (signed in): edit and remove videos right from their cards. Removing a video that’s on a task asks whether to remove just that video link or the whole asset line.',
      },
    ],
  },
  {
    version: '0.19.1',
    date: '2026-12-04',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView: the arrows for scrolling a row sit right on the row’s edge and stand out a little more.',
      },
    ],
  },
  {
    version: '0.19.0',
    date: '2026-12-04',
    notes: [
      {
        kind: 'new',
        text: 'Link previews: shared links to the dashboard and to GCMC VideoView now show their own title, description and picture (in Teams, Slack, email…).',
      },
      {
        kind: 'improved',
        text: 'VideoView Settings: All videos is the first tab and opens by default; every video there can be edited — ones on tasks open their task’s assets.',
      },
      {
        kind: 'improved',
        text: 'Task assets: an asset line’s images and videos show as tidy, equal tiles, with each video’s VideoView category right under it.',
      },
    ],
  },
  {
    version: '0.18.1',
    date: '2026-12-04',
    notes: [
      {
        kind: 'improved',
        text: 'VideoView Settings: Add a video stays at the top, with Settings and All videos as two tabs below it.',
      },
      {
        kind: 'improved',
        text: 'VideoView on phones: the full logo at the top (search opens from the bottom bar), a Category / Time switch in the chip row, and smaller cards so more fit.',
      },
    ],
  },
  {
    version: '0.18.0',
    date: '2026-12-04',
    title: 'GCMC VideoView',
    notes: [
      {
        kind: 'new',
        text: 'The Videos Hub is now GCMC VideoView — in the sidebar, Settings, its logo and everywhere it’s mentioned.',
      },
      {
        kind: 'new',
        text: 'VideoView default theme (Settings → VideoView): what it opens in for people who haven’t picked a theme — Dark for now. Its display and category settings are now also on VideoView’s own Settings page.',
      },
      {
        kind: 'fixed',
        text: 'VideoView no longer crashes on iPhone Safari: on phones and tablets the cover shows its picture and cards don’t preview — tap a video to watch.',
      },
    ],
  },
  {
    version: '0.17.4',
    date: '2026-12-04',
    notes: [
      {
        kind: 'improved',
        text: 'Videos Hub on phones: the cover’s controls no longer cover the title, the video’s details scroll under the player with the close button always at hand, Settings is in the bottom dock, and its video list shows as cards.',
      },
    ],
  },
  {
    version: '0.17.3',
    date: '2026-12-04',
    notes: [
      {
        kind: 'improved',
        text: 'Videos Hub: a bigger logo, softer rounded Category / Time switch, and a search box without an outline.',
      },
    ],
  },
  {
    version: '0.17.2',
    date: '2026-12-04',
    notes: [
      {
        kind: 'improved',
        text: 'Videos Hub: while the videos load, the page shows placeholder shapes (cover, rows, menu) instead of saying there are no videos yet.',
      },
    ],
  },
  {
    version: '0.17.1',
    date: '2026-12-04',
    notes: [
      {
        kind: 'improved',
        text: 'Videos Hub: a more relaxed page — bigger category headings, larger video cards with more room between rows, and drag a row sideways with the mouse to scroll it.',
      },
      {
        kind: 'improved',
        text: 'Videos Hub: the selected Category / Time option is a touch easier to see, and the video view no longer lists “More like this”.',
      },
    ],
  },
  {
    version: '0.17.0',
    date: '2026-12-04',
    title: 'Videos Hub: categories, real videos, its own Settings',
    notes: [
      {
        kind: 'new',
        text: 'Video categories: defined in Settings → Videos Hub, each with a Material icon (pick from a searchable grid), in sidebar order. Every video now needs at least one — chosen in the task form and Quick add, where a new category can also be made on the spot.',
      },
      {
        kind: 'new',
        text: 'The Videos Hub now shows the team’s real videos from tasks. Titles are YouTube’s by default, or the asset’s name (Settings → Videos Hub → Video titles).',
      },
      {
        kind: 'new',
        text: 'Videos Hub Settings (signed in): add videos that aren’t on any task, and see every video the hub shows in one table — with its categories, source task, FA link and date.',
      },
      {
        kind: 'new',
        text: 'Videos Hub: open a video’s task from its card (“Open task”) or its details; signed in, edit the task or its assets right there. Browse by category or by upload date (last month, last year, a custom span).',
      },
      {
        kind: 'improved',
        text: 'Videos Hub: a calmer full view (facts list, YouTube link, FA link you can copy), Museo cover titles, a flatter menu switch, and the menu’s edge toggle hides when the pointer rests.',
      },
      {
        kind: 'improved',
        text: 'Settings is split into tabs — Dashboard, Calendar and Videos Hub — with the version in the header; Settings now sits at the bottom of the sidebar.',
      },
      {
        kind: 'new',
        text: 'Task List: when a search finds nothing, press Enter to start a new task with that name.',
      },
    ],
  },
  {
    version: '0.16.1',
    date: '2026-12-03',
    notes: [
      {
        kind: 'improved',
        text: 'Videos Hub: with the menu collapsed, hovering an icon shows its name and count straight away. Rows of videos now simply crop at the edges instead of fading.',
      },
    ],
  },
  {
    version: '0.16.0',
    date: '2026-12-03',
    title: 'Assets and the Videos Hub',
    notes: [
      {
        kind: 'new',
        text: 'Assets on every task: one line per deliverable with its name, its FA (final artwork) link to where the files live, and a demo — uploaded images or a YouTube / Vimeo link (videos are never uploaded). Only the name is required. Links are checked before they can be saved, and videos are confirmed with YouTube or Vimeo. The Assets panel saves on its own, lines fold to one row, and a green tick on the Assets button shows the task has some.',
      },
      {
        kind: 'new',
        text: 'Shared FA folders: the FA field offers links already used on this task and on others, says where a link is shared, and "Replace everywhere" re-points a moved folder on every asset that uses it.',
      },
      {
        kind: 'new',
        text: 'Right-click a task in the list for quick actions: add an asset in a small dialog, open its assets, star it, show only its campaign or squad, copy its code or name, see its history, or delete it.',
      },
      {
        kind: 'new',
        text: 'GCMC Videos Hub (in the sidebar, above Help): the team’s videos in one place for stakeholders — a featured video playing at the top, rows by category, previews on hover, and each video’s FA link one click away. In light and dark. It shows demo videos from RMIT’s YouTube channel for now.',
      },
      {
        kind: 'improved',
        text: 'Task details lists each asset with its FA link and demo, and the edit log records asset changes.',
      },
    ],
  },
  {
    version: '0.15.0',
    date: '2026-12-03',
    title: 'Day by day',
    notes: [
      {
        kind: 'new',
        text: 'Under the workload chart, a day-by-day strip: one square per day, each month under its part of the chart, coloured by how busy that day was. Hover a day to read it; click it to see the tasks running that day. In Compare mode each day is coloured by how it changed against the same weekday last year — red busier, navy quieter.',
      },
      {
        kind: 'new',
        text: 'The workload chart reads by month too: hover anywhere in a month for its hours (and last year’s, in Compare), click to see the tasks that started that month. Month names now sit in the middle of their month and light up with it.',
      },
      {
        kind: 'improved',
        text: 'The Mix panel is a two-ring donut with its list beside it — last year on the inner ring in Compare mode. It always keeps your chart groups (at most eight segments), even when the list is switched to individual types, and the list scrolls inside the panel instead of stretching it.',
      },
      {
        kind: 'improved',
        text: 'The bottom panels line up with the cards above, and on a 16:9 or 16:10 screen the whole dashboard fits without scrolling. Panels keep their size whatever you switch — grouping, readings, Compare. Squads demand distribution is hidden for now while a clearer design is chosen.',
      },
      {
        kind: 'improved',
        text: 'Task details is more compact: tags in one row, dates and people in one strip, each function on a line or two.',
      },
      {
        kind: 'fixed',
        text: 'With a panel open full screen, the tasks you click now open on top of it instead of behind it — and Escape closes the pop-up first, then full screen.',
      },
    ],
  },
  {
    version: '0.14.0',
    date: '2026-11-12',
    title: 'One Mix panel',
    notes: [
      {
        kind: 'improved',
        text: 'Asset mix and Work type mix are now one Mix panel with a switch: Assets, Work types — and a new Effort reading, which shows where the hours went rather than how many things were made. A half donut shows the split against a percentage scale, with every item listed beside it; click a slice or an item to see its tasks. Grouping, Compare and full screen work as before.',
      },
      {
        kind: 'new',
        text: 'Squads demand distribution has an Effort tab: each work type weighted by the hours behind it, not the asset count — so a squad whose briefs are slow to make shows its real pull on the team.',
      },
    ],
  },
  {
    version: '0.13.0',
    date: '2026-11-09',
    title: 'Your squad, everywhere',
    notes: [
      {
        kind: 'new',
        text: 'The Squad filter is now on the Task List and the Calendar too, and it follows you: pick DOM on the dashboard and the Task List and Calendar open on DOM as well. A squad’s link (…?squad=INTON) works on all three pages.',
      },
      {
        kind: 'improved',
        text: 'On the Task List, the Squad dropdown in the header and the squad filter in the list are the same filter — pick several squads in the list and the header shows how many.',
      },
    ],
  },
  {
    version: '0.12.0',
    date: '2026-11-09',
    title: 'Your squad’s view',
    notes: [
      {
        kind: 'new',
        text: 'A squad filter on the dashboard, next to All GCMC. Pick DOM, INTON or any other squad and every panel shows only that squad’s work — year, half and Compare included. The choice is part of the page address, so each squad can bookmark its own view, or be sent a link that opens straight into it.',
      },
      {
        kind: 'new',
        text: 'With a squad selected, the demand panel becomes that squad’s share of demand — given the wider part of the bottom row: for every asset or work type it asked for, how much of all GCMC’s output of that type was theirs. Hover a column for the actual numbers. Tasks by squad and Assets by squad stack into one column and show the squad against all other squads combined.',
      },
      {
        kind: 'improved',
        text: 'Clicking a number on the dashboard now opens the matching tasks in a large pop-up over the dashboard instead of leaving it. Close it and you are exactly where you were — same filters, same year, same scroll. “Open in Task List” at the top still takes you to the full page.',
      },
      {
        kind: 'improved',
        text: 'The dashboard’s filters are labelled (Function, Squad), the Total / By year / By half switch looks like the three-way choice it is, and the workload chart has a faint grid so a peak or a task can be read against its month.',
      },
      {
        kind: 'new',
        text: 'Click the RMIT logo for About: what the dashboard is for, which version is running, where its data lives and whether it is updating live.',
      },
      {
        kind: 'fixed',
        text: 'On very wide screens (1440p, 4K) the big Volume and Effort numbers grew into the panel titles above them. They now stop at a size that fits; full screen still shows them larger.',
      },
    ],
  },
  {
    version: '0.11.0',
    date: '2026-11-03',
    title: 'GCMC Dashboard',
    notes: [
      {
        kind: 'improved',
        text: 'The app is now called the GCMC Dashboard. Same address, same data — only the name in the sidebar, the header and the browser tab changed.',
      },
      {
        kind: 'improved',
        text: 'The dashboard always reads in Effort. The Assets / Effort switch is gone: the workload chart is in hours and the headline is the Volume and Effort pair, for everyone. Asset counts are still right there in the Volume panel, the task list and every export, which keep counting each asset as one.',
      },
      {
        kind: 'new',
        text: 'Calendar — a whole year as twelve month grids, each day coloured by the work running on it, with Victorian and Vietnamese public holidays and the RMIT closure marked. Hover a day to see its tasks, hover a task to see its span. Team holidays can be added in Settings → Holidays & closures.',
      },
      {
        kind: 'new',
        text: 'Any dashboard card can open full screen — hover it and use the control beside the “?”. It stays live, and some panels show more when they have the room.',
      },
      {
        kind: 'new',
        text: 'An Assets tab for monday.com items: a task’s deliverables as lines, each with its people in charge, status and due date, shared and live for everyone looking at it. Its totals always match the task’s counts on the dashboard.',
      },
      {
        kind: 'improved',
        text: 'Removed Showcase and Advisor. Showcase links no longer open and land on the dashboard instead; task demo images are unaffected.',
      },
    ],
  },
  {
    version: '0.10.0',
    date: '2026-07-27',
    title: 'Effort by default',
    notes: [
      {
        kind: 'improved',
        text: 'The dashboard now opens in Effort mode. “Workload across the year” reads in hours from the start, rather than counting a banner and a video as the same job — the Assets / Effort switch still flips it back at any time, and the choice is remembered per browser. Nothing stored or exported changed: those still count every asset as one.',
      },
      {
        kind: 'improved',
        text: 'Output rates now sit at the top of Settings → Timing & effort in their own panel with a red “Edit rates” button — they’re what Effort mode reads, so they’re the setting worth filling in. Turnaround per task size moves below.',
      },
      {
        kind: 'new',
        text: 'Output rates now keep an edit log. Every save records who changed which rate and what it was before — “Statics: 12 per 1 day → 8 per 1 day” — and so do the two indirect routes: renaming an asset type carries its rate to the new name, and removing one drops the rate entirely. Open it with “History” at the bottom of the rates window; the most recent 100 changes are kept. Because a rate re-scales every hours figure on the dashboard, this is the only place the old numbers survive, which is what lets a total that moved be explained.',
      },
      {
        kind: 'fixed',
        text: 'Settings list rows (squads, campaigns, work and asset types, people, functions, snapshots) were meant to sit on a faint tint but were rendering completely see-through, so they read as bare outlines — and hovering one faded it further, as if it had been disabled. Rows now carry that tint, and hovering lifts them instead.',
      },
      {
        kind: 'improved',
        text: 'Asset mix and Work type mix keep their full-size donut. Long category names were quietly squeezing the ring; the legend is now capped at half the panel, and a name too long for it fades at the tail and scrolls when you hover its row.',
      },
      {
        kind: 'improved',
        text: 'Long task names no longer just get cut off. In the task list they fade out at the tail and gently scroll to reveal the rest when you hover the row, then glide back when you move away. The edit-log title does the same — and it no longer runs past the edge of the window.',
      },
      {
        kind: 'new',
        text: '“Hide unused” switches on each function’s Work type(s) and Assets lists, so editing a task shows just the work types it uses and the assets with a number against them instead of the whole catalogue. They start on when you open an existing task and off when you register a new one, where everything still needs to be pickable. Purely a view: nothing is deselected, and what each function offers is still set in Settings → Functions.',
      },
      {
        kind: 'new',
        text: 'The task list has quick column switches — Code, Types, People and Half can each be turned off from the top of the table, and everything you switch off becomes room for the task name. The choice is remembered in your browser only, so it never changes anyone else’s view. The Actions column is gone too: the edit log and Delete both live inside a task’s edit window, and the width reads better spent on the name.',
      },
      {
        kind: 'new',
        text: 'Advisor — a new page in the sidebar, currently a preview of what’s coming. It will read the whole task record at once and write up what the years actually show: where effort and output pull apart, which formats eat the hours, when the peaks land.',
      },
    ],
  },
  {
    version: '0.9.0',
    date: '2026-07-26',
    title: 'Effort goes live',
    notes: [
      {
        kind: 'improved',
        text: 'Effort mode is no longer experimental — it’s an official way to read the dashboard, and the “Experimental” tags are gone from the switch, the Effort panel, the explainer and the output-rates editor. The rates editor now says what the rates actually drive instead of “nothing uses these yet”. Nothing about how it works changed: exports and stored totals still count every asset as one.',
      },
      {
        kind: 'improved',
        text: '“Tasks by person” has been removed from the dashboard, along with its show/hide toggle in Settings — the mix panels now always sit two-up, which gives “Workload across the year” the wider layout permanently. Per-person numbers are still tracked: filter the task list by person, export them in the CSV, or see “Busiest people” in a Showcase.',
      },
      {
        kind: 'improved',
        text: 'The Help guide is now laid out like documentation: three tabs (The dashboard · Recording work · Settings & more), an “on this page” contents panel that follows your scrolling, and links between sections that jump you straight to the right tab. It also gained close-ups of the monday.com auto-fill, the per-function workload tabs and the task list.',
      },
    ],
  },
  {
    version: '0.8.0',
    date: '2026-07-26',
    title: 'Effort-weighted workload',
    notes: [
      {
        kind: 'new',
        text: 'The dashboard can now be read as EFFORT instead of asset count — an Assets / Effort switch beside the function filter, with a “?” explaining it and letting you edit the rates on the spot. Effort weights each deliverable by how long its asset type takes, re-draws the workload chart in hours, and swaps the hero cards for a compact Volume panel plus an Effort panel (total hours, hours per asset, top 3 time consumers). It changes only how the dashboard reads, and only for you: every export and stored total still counts each asset as one.',
      },
      {
        kind: 'new',
        text: 'Help & user guide — a full in-app manual (sidebar, just above Showcase) covering recording work, every dashboard panel with real screenshots, Effort mode, comparing years, the task list, settings, the Showcase and how data is stored. Every dashboard panel also gained its own “?” with a plain-language explanation and a worked example.',
      },
      {
        kind: 'new',
        text: 'Output rates — record roughly how many of each asset type the team finishes, and in how long: “300 per 1 day”, “1 per 2 weeks”, per hour, day or week. Set them in Settings → Timing & effort → “Set rates”. Each row draws a heat-mapped bar to scale, so the gap between a photo edit and a publication is visible as you type, with a one-off “Sort by effort” button (rows never re-rank mid-edit). These rates are what the Effort view weighs each deliverable by',
      },
    ],
  },
  {
    version: '0.7.0',
    date: '2026-07-24',
    title: 'Chart groups & task edit logs',
    notes: [
      {
        kind: 'new',
        text: 'Chart groups — bundle asset / work types into named, coloured groups so the dashboard mix and demand charts stay readable. Configure them in a drag-and-drop pop-up (gear on each panel; drafts commit on Save), synced across devices. Grouped slices carry a small stack icon, click through to exactly their tasks, and each panel has its own local Group switch to flip back to the full individual view.',
      },
      {
        kind: 'new',
        text: 'Per-task edit log — every create and edit is recorded with its time, author and what changed. Open it from the small history icon next to a task’s delete button; the log is removed together with the task.',
      },
      {
        kind: 'improved',
        text: 'The mix panels adapt to their width: a ranked donut when there’s room, a 100% stacked bar in narrow columns — no more truncated legends. Both are ranked largest-first.',
      },
      {
        kind: 'improved',
        text: 'An off function tab in the task form can be switched on right from its prompt, and the monday-ID fields in Settings → People got tidier (wider, clear button inside the field).',
      },
    ],
  },
  {
    version: '0.6.1',
    date: '2026-07-24',
    title: 'Update prompt polish',
    notes: [
      {
        kind: 'improved',
        text: 'The “update available” prompt now opens as a centered dialog over a dimmed, blurred backdrop so it clearly takes focus until you refresh or dismiss it.',
      },
    ],
  },
  {
    version: '0.6.0',
    date: '2026-07-24',
    title: 'Update notifications',
    notes: [
      {
        kind: 'new',
        text: 'The app now tells you when a newer version is live — a small panel appears over whatever you’re doing, with the changelog (collapsed) and a refresh button. Nothing reloads until you choose to.',
      },
    ],
  },
  {
    version: '0.5.0',
    date: '2026-07-24',
    title: 'Drafts, stars & group merging',
    notes: [
      {
        kind: 'new',
        text: 'Draft tasks — if registering fails validation, you can save the task as a draft with just its name. Drafts show faded in the task list (with a drafts-only filter) and stay out of every dashboard number until completed.',
      },
      {
        kind: 'new',
        text: 'Star tasks from the task-panel header and filter the task list to starred only — a quick personal marker.',
      },
      {
        kind: 'new',
        text: 'Merge groups in Settings — click any squad, campaign, type or person to rename it or migrate all of its tasks into another item. Deleting a used item now asks where its tasks should go (defaults to “Others”).',
      },
      {
        kind: 'improved',
        text: 'The task form went two-column on desktop: a big full-width name field up top, compact detail groups on the left and the function workload panel on the right. Function tabs can be viewed while off (with a turn-on prompt), connect seamlessly to their panel, and only auto-enable when a matching person is newly added.',
      },
      {
        kind: 'improved',
        text: 'Function colours are more vibrant and always readable; red is reserved for the app itself. The dashboard function filter is single-select — hold Ctrl (⌘ on Mac) to pick several — and clicking a donut segment opens the task list scoped to exactly those tasks.',
      },
      {
        kind: 'improved',
        text: 'Task-list search tolerates any word order, and backups / snapshots / CSV round-trips carry the new per-function, draft and star data.',
      },
    ],
  },
  {
    version: '0.4.0',
    date: '2026-07-22',
    title: 'Auto-select keywords & quick edits',
    notes: [
      {
        kind: 'new',
        text: 'Squad & Campaign items can carry auto-select keywords (the tag button in Settings): when a new task’s name contains one, that squad/campaign is picked for you automatically. Your manual choice always wins.',
      },
      {
        kind: 'new',
        text: 'On a function tab you can “+ Add” a work or asset type on the spot — pick one that tab doesn’t offer yet, or type a brand-new name to create it. New types are saved to Settings automatically, no detour needed.',
      },
      {
        kind: 'improved',
        text: 'monday.com auto-fill is much faster — each board is fetched in a single request, all boards in parallel, with a short cache so repeat searches are near-instant.',
      },
      {
        kind: 'improved',
        text: 'Removing anything from a Settings list now always asks first — even items no task uses.',
      },
      {
        kind: 'improved',
        text: 'Clearing a task’s name also clears its code, a work/asset picker has a one-tap “Clear”, and long Settings lists fade at the bottom while there’s more to scroll.',
      },
    ],
  },
  {
    version: '0.3.0',
    date: '2026-07-21',
    title: 'Workload by function',
    notes: [
      {
        kind: 'new',
        text: 'GCMC functions — Vietnam Design, Melbourne Design, Production and Contents each record their own work types, asset counts and optional timeline on a task, via colour-coded tabs in the task form. All tasks recorded before this release belong to Vietnam Design.',
      },
      {
        kind: 'new',
        text: 'Settings → Functions: add, rename, colour and remove functions, and tick exactly which work / asset types each function’s tab offers. Newly added types stay off every tab until you opt a function in — renaming or removing a type updates those tabs automatically. Work types and asset types now share one “Types” card.',
      },
      {
        kind: 'new',
        text: 'The master timeline auto-extends (highlighted) when a function’s timeline reaches outside it, and registering a task code that already exists is blocked with a jump to the existing task.',
      },
      {
        kind: 'new',
        text: 'Dashboard function filter — an "All GCMC" dropdown in the top bar isolates one or more functions (shared tasks count only their slice of the assets); the static year and Live badges made way for it.',
      },
      {
        kind: 'improved',
        text: 'Demo images moved next to the form’s footer actions. monday.com auto-fill still prefills the task-level name, code, timeline, size and people.',
      },
    ],
  },
  {
    version: '0.2.0',
    date: '2026-07-20',
    title: 'Showreel & monday.com',
    notes: [
      {
        kind: 'new',
        text: 'Find on monday.com — a lookup button in the New Task dialog prefills an item’s name, code, timeline dates and T-shirt size from the demand-tracker board.',
      },
      {
        kind: 'improved',
        text: 'Showreel rebuilt to the 2025 RMIT brand storyboard: per-scene red / navy / white panels, bold kinetic single-stat beats, a cycling top-3 spotlight, and workload lines that draw in — all seeded for variety.',
      },
      {
        kind: 'improved',
        text: 'Dashboard comparison: same-period “match range”, per-squad year-over-year % deltas, and a left-to-right workload-line draw.',
      },
      {
        kind: 'improved',
        text: 'Kiosk-ready: “today”-relative views (match range, the “Now” marker, current-year default) refresh on their own at midnight — no manual reload.',
      },
      {
        kind: 'fixed',
        text: 'The Showreel builder and player are hidden on mobile and disabled in the mobile tab bar.',
      },
    ],
  },
  {
    version: '0.1.0',
    title: 'Initial release',
    notes: [
      { kind: 'new', text: 'Workload dashboard — hero stats, charts, and the squads demand distribution.' },
      { kind: 'new', text: 'Task list with search, multi-select filters, sorting, and CSV import / backup.' },
      { kind: 'new', text: 'Editable settings groups, per-task demo images, and year snapshots (freeze / restore).' },
      { kind: 'new', text: 'Animated Showcase mode and a sign-in gate (browse for all, edit for signed-in users).' },
    ],
  },
]
