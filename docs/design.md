# Design — User-facing behavior

## Main page

- The page fills the browser viewport.
- The layout stacks a top row above the main body.

## Top row

- The left side shows a Documents button and the `TTS` title.
- The right side shows a toolbar with a language button, a theme button, a
  settings button, and a profile button (sign-in when logged out, account or
  admin entry when logged in).
- Activating the Documents button toggles the documents drawer.
- Activating the language button opens a language panel; on phone-class
  viewports it opens as a bottom sheet instead of an anchored popover.
- The language panel lists English, Traditional Chinese, and Simplified Chinese
  in their respective languages.
- Activating the theme button opens a color-theme panel; on phone-class
  viewports it opens as a bottom sheet instead of an anchored popover.
- The theme panel lists Dark, Ember, Forest, Graphite, Plum, Nebula, Light,
  Mint, Sepia, Lavender, and Olive; the active theme shows a selected marker and each
  option carries its own icon, while the trigger uses a static palette icon.
- Dark is the default theme, and the choice persists across reloads.
- Activating the settings button opens the settings dialog.

## Main body

- The main body stacks playback controls above the editor.
- The editor shows line numbers.
- The playback controls include Play/Stop, Reset, Save, Copy, Delete (when a
  document is open), Info, Clone (when a document is open), and Upload.
- On narrow layouts the actions collapse into a `More actions` overflow menu;
  Upload and Info stay reachable at every width, and the inline set grows as the
  container widens.
- Playback speed is configured in the settings dialog's Speed tab and applies
  live during playback.

## Playback

- The playback button is enabled only when there is input text.
- Playback speaks the full editor content when no text is selected. When the
  editor has a non-empty text selection before Play, playback is scoped to that
  selected text only.
- Playback splits the input into segments and speaks them sequentially.
- During playback, the current spoken word is shown with a separate playback
  highlight in the editor: light-blue for full-document playback and emerald green when the word lies inside a manual text selection so the highlight remains visible above the blue selection background. The Info panel's active sentence/word row stays light-blue (cyan) in both modes.
- During playback, the playback button becomes a Stop button.
- Activating Stop ends playback and clears the playback highlight.
- The editor's native text selection remains the user's selection; when
  playback starts from a selection, that native selection stays visible under
  the playback highlight.
- While playback is active, pointer range selection is disabled (drag/shift-select collapses to caret) while caret movement remains enabled to seek playback.
- Playback controls appear above the editor once synthesis has produced a
  result or cached synthesis is available: chips showing the current language,
  voice, and segment counter, plus a seek slider with elapsed and total time.
  While the first synthesis is still running, the row already appears with a
  live progress readout (`Synthesizing {done}/{total}`) instead of staying
  hidden until the first segment lands.
  Opening or switching to a document with cached audio shows them immediately;
  editing the content hides them until the cache refreshes after a short pause.
- Clearing all client-side synthesis cache while the editor is open hides the
  playback controls and clears the Info panel rows for the current document;
  clearing selected cached entries does so only when the current playback/caret
  position belongs to one of the cleared segments.
- When a manual selection exists before Play and matching cached audio is
  available, the controls and Info panel scope to only the selected text even
  before playback starts, but no playback word highlight is shown until Play is
  clicked.
- Dragging the seek slider previews the position; releasing starts or resumes
  playback there.
- The language, locale, gender, and voice chips are dropdowns forming a
  cascade: language → locale → gender → voice. Picking a value overrides the
  position segment's language, respectively the voice for its language (locale
  and gender picks resolve to the first matching voice), for the active
  session only; the persisted default voice settings stay untouched. The
  locale chip lists the locales available for the current language and the
  gender chip lists the genders for the current language and locale; each is
  hidden when only one option exists. The voice chip lists only voices in the
  current locale. The language chip is disabled while playback runs; the
  locale, gender, and voice chips stay usable during playback, retargeting to
  the playing segment, and are disabled while a voice switch is in flight.
- Changing the voice model during playback stops at the current word,
  resynthesizes the current segment with the new voice, and resumes from the
  same word once synthesis is ready; the status line reports the switch while
  synthesizing (with a spinner) and then the tail re-synthesis progress, and
  Play is inert until the resume starts. A Stop during the
  switch leaves playback stopped instead of resuming. When the stop lands at
  the spoken end of the segment, playback finishes instead of resuming.
- A failed synthesis or playback run reports the failure on the status line:
  the specific reason when the server supplies one, otherwise a generic
  playback-failure message.

## Upload

- An Upload action loads a local text file into the editor.
- When the button panel has room, Upload appears as a button at the end of the
  panel; on narrower layouts it moves into the overflow menu.
- Uploading replaces the entire editor content.
- When the editor has unsaved changes, a discard confirmation is shown before
  the file picker opens; cancelling keeps the current content.
- Dropping a text file onto the Upload button imports it through the same flow
  as picking: discard confirmation first when the editor has unsaved changes,
  then validation and replacement. The button highlights while a file is
  dragged over it.
- Files are read as UTF-8 text. A file larger than 1 MiB of encoded text, one
  that fails to read, or one that is not entirely readable text — binary
  content such as control characters or invalid UTF-8 — is rejected with a
  transient status message above the editor; a successful load confirms there
  as well.

## Documents

- A Documents button toggles a side drawer that lists saved documents.
- The drawer has a `New document` button and a search field filtering rows by
  name; the list is empty before any document is saved.
- On large screens the drawer is docked inline and starts expanded; the
  Documents button can collapse it to free editor space and re-open it.
- On mobile the drawer overlays the content and also closes on Escape and on
  tapping the dark backdrop; Escape closes the drawer directly rather than
  first clearing the search field.
- Activating a row opens that document without forcing editor focus; focus remains governed by the drawer interaction. Creating a new document closes the drawer and restores editor focus after the visibility change.
- Documents persist both in the browser's `localStorage` and, when signed
  in, in the per-user server store; the drawer lists the merged union
  deduplicated by doc id. Saving while logged out keeps the browser copy
  only until the next sign-in merges it upward. Opening a clean browser-only
  document while signed in keeps Save enabled so it can be pushed to the
  server; Save disables again once the server holds the copy.
- Clicking the profile button while signed in as a user opens an Account
  dialog showing the username with a sign-out action; admins go to
  `/admin/properties` instead and signed-out visitors open a sign-in dialog
  in place (the same sign-in / create-account form as `/login`, hosted in a
  dialog). Admin sign-ins from the dialog still navigate to
  `/admin/properties`.
- Opening a different document, starting a new document, cloning, uploading, or
  resetting with unsaved edits shows a discard confirmation first; cancelling
  keeps the current content.
- The open document's name shows as an inline editable title above the editor;
  editing and committing it renames the document.
- Save (the Save button or `Ctrl`/`Cmd`+`S`) opens a name dialog; saving under a
  name owned by a different document asks for confirmation before replacing it.
- Clone detaches the current content into a new, unsaved document carrying the
  same text; nothing is persisted until it is saved under a name.
- Copy copies the editor text to the clipboard and confirms success or failure
  via the action icon.
- Reset reverts to the saved document (or empties the editor when none is open).
- Deleting a document (via the toolbar Delete action when a document is open)
  asks for confirmation; deleting the open document clears it from the editor.

## Metadata panel

- An Info button toggles a metadata panel.
- The panel lists each spoken sentence for the current document during playback;
  the row count equals the number of sentences, not segments.
- The sentence table shows expand, play, number, offset, language, and text; the
  spoken row is highlighted while playing. The expand control reveals a word
  sub-table (play, word number, offset, text) for sentences with word timing.
  When Edge under-splits a segment (e.g. CJK text separated by spaces or commas),
  the panel synthesizes one row per highlight range with interpolated timing so
  each sentence still appears on its own row.
- The panel is empty before any playback.
- The panel's column headers are localized with the rest of the interface.
- Activating a sentence or word row (pointer or keyboard) replays from that
  position; per-row speaker buttons first try already-cached segment audio
  (derived from sentence/word boundaries and segment range offsets) and fall
  back to isolated fragment synthesis only when the segment is absent, is not
  cached, or no reliable time window can be derived.
 - A search field filters rows by text, offset, language, or word text.
 - A follow toggle scrolls the panel to keep the spoken row visible; scrolling
    respects reduced-motion preferences.
 - Each sentence with word timing has a per-row expand control; a bulk control
    above the table expands or collapses all currently visible word tables at
    once (filtered rows only, keyboard reachable, `Expand all` / `Collapse all`
    labels, offset-stable keys so filtering does not reopen the wrong rows).
 - Editing the editor content clears the rows and marks them stale; a status hint
    shows the rows were cleared, and the panel shows the cached segment rows again
    after a short pause once playback re-reads the synthesis cache.

## Settings dialog

- The dialog has `Voices`, `Speed`, and `Synthesis` tabs.
- The Voices tab lists all supported languages from the reference script.
  Chinese includes the spoken-language groups `Mandarin`, `Cantonese`,
  `Taiwanese`, and `Northeastern Mandarin` (Cantonese voices are merged into
  Chinese; group labels omit `Traditional`/`Simplified`).
- Languages with one spoken-language group show one voice-model dropdown.
- Languages with multiple spoken-language groups show a spoken-language
  dropdown and a voice-model dropdown.
- The Speed tab shows the default speed field (`1` as the default, NumberInput
  with `0.25–3` range and `0.25` step).
- The Synthesis tab contains a Synthesis concurrency field that caps how many
  segments synthesize in parallel and a Cache entry showing how many segments
  have stored synthesis and the total size on disk, with buttons to clear
  every cached audio file and to view cached segments in a dialog.
- The Synthesis cache dialog shows a full-width table (`Lang`, `Voice`, `Text`,
  `Size`, `Saved`) that is sortable by header, paginated, and searchable;
  the table fills the remaining vertical space of a fixed tall dialog shell
  with pagination pinned at the bottom, so the dialog itself never vertically
  scrolls. A button panel offers Play (selected entries, sequential), Clear
  (selected entries), and Clear-all. Each cached segment is keyed by
  `text + voice` and may be shared across documents, so no `Document` column
  is shown. Playback at any speed reuses the same `1×` cached audio via
  `playbackRate`.
- The dialog keeps the same outer size across all tabs, anchored to the Voices
  tab (largest content); switching to Speed or Synthesis does not shrink the
  dialog.
- The Voices tab has a search box filtering languages and voices by language
  name or voice name.

## Login page

- `/login` shows no form: unauthenticated visitors are sent to the editor with
  `?login=1`, which auto-opens the sign-in dialog once (the param is stripped
  without navigating). It serves direct visits and admin redirects; the
  editor's profile button and the session-expired toast open the same form as
  an in-editor dialog.
- On success, admins go to `/admin/properties` and users go back to the
  last-opened document (the active slug persisted in `localStorage`; `/`
  for a fresh buffer). Already-authenticated visitors are bounced away from
  `/login` to that same document.
- Explicit sign-out lands on the editor root (`/`); only expired sessions
  redirect to `/login`.

## Admin page

- `/admin` requires an admin session; visitors without one are redirected to
  `/login`. The header carries language/theme menus plus back-to-editor and
  sign-out actions, and the body shows `Properties` / `Synthesis cache` tabs.
- The Properties tab lists each managed property with its label, description,
  key and env key, source badge (`File`/`Environment`/`Default`), a number
  input, per-row revert-to-default, and Apply/Reload/Reset buttons.
- The Synthesis cache tab shows server cache stats (`entries · bytes`), a
  selectable, sortable, paginated, searchable table (`Text`/`Voice`/`Size`/`Saved`),
  and Play / Clear-selected / Clear-all controls (Play runs the selected
  entries sequentially and toggles to Stop). New entries record text/voice
  metadata; legacy entries show the hash key with `—` for text/voice until
  re-synthesized.

## Responsive behavior

- The page works on both desktop and mobile layouts.
- Toolbar actions remain reachable and comfortably tappable on mobile.
- The header language and theme menus use a bottom-sheet presentation on
  phone-class viewports so options stay thumb-friendly without switching to
  a native picker. The sheet slides up on open, follows a downward drag with
  snap-back, and dismisses past the drag threshold; motion is disabled when
  reduced motion is requested.
- Dialogs and option panels remain usable without hover.

## Accessibility

- All controls are keyboard operable.
- Icon-only buttons expose accessible names.
- Focus states are clearly visible.
- The language and theme menus support full arrow-key navigation and return
  focus to their trigger on close.
- Live announcements cover playback state changes only; per-second progress
  details are hidden from assistive technology.
- Motion during panel and playback-state transitions respects reduced-motion
  preferences.
