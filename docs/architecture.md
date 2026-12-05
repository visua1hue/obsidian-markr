# Architecture notes

Decisions and constraints that the code doesn't show on its own. Read this before changing rendering, matching, or commands.

## License

Markr is a clean-room rewrite inspired by [List Callouts](https://github.com/mgmeyers/obsidian-list-callouts). That plugin is GPL-3.0 and Markr is MIT. Never copy code from it. Reading it to understand behavior is fine.

## Rendering

Live Preview (`src/editor/viewPlugin.ts`) adds two decorations per marked list line:

1. A `Decoration.line` on the line element for the band. It stays on while the cursor is on the line, because the band is the marker's effect, not markdown syntax.
2. A decoration on the trigger range:
   - `Decoration.replace` with a `BadgeWidget` (drawn priority glyph or icon) while the trigger is hidden.
   - `Decoration.mark` that styles the raw trigger text while a cursor or selection touches it, edges included. The cursor after the space that follows the trigger doesn't count, so typing the item text never reveals it.

Reading view (`src/reading/postProcessor.ts`) wraps each marked item's own label run in one `.mr-rv-row`. The tint never spills into nested lists, continuation paragraphs, or lines after a `<br>`. Live Preview is the reference look, so align Reading view to it, not the other way round.

Both views decide with `matchListLine` on the markdown line. Rendered text has lost the markdown, so `==! x==`, `\! x` and `&#33; x` all read as `! x` there. Reading view finds the line from `ctx.getSectionInfo()` and the item's `data-line`. Where Obsidian gives no section info, as in embeds and hover previews, it falls back to matching the rendered text.

The post-processor skips items it already marked, so a settings change that alters what Reading view draws (`readingViewChanged` in `src/reading/refresh.ts`) renders every loaded note again with `previewMode.rerender(true)`. A 3000-line note takes 12 to 19 ms and keeps its scroll position.

Colors are inline CSS variables on each decoration (`src/theme/cssVars.ts`). `styles.css` picks the light or dark set from `body.theme-light` or `body.theme-dark`, and only under `body[data-markr]`, which `main.ts` sets on load and removes on unload.

### Approaches that failed

- Wrapping the whole line body in an inline `Decoration.mark` to tint it. It fought Obsidian's own decorations for links, code, and brackets, broke backgrounds on wrapped lines, and broke click to cursor mapping. Never wrap broad, richly decorated editable content in your own inline mark.
- A fixed-size widget over text whose width varies, swapped for a padded mark on cursor enter. The body text jumped on every swap. A widget and the raw trigger it replaces must take the same space.

Before changing how colors are stored, read, or reset, run the upgrade cases in `docs/upgrade-cases.md`. Markers from before 0.6 can't be told apart from 0.6 ones edited in light mode, so changes there reach old settings too.

## Icons

`drawIcon` in `src/icons/vaultIcons.ts` draws both Obsidian's built-in icons and custom icons from SVG files in the vault. A marker stores a custom icon as `vault:<path>`, not a copy, so editing the file updates every badge that shows it (`vaultEvents.ts`).

Treat vault SVG files as untrusted input. `svgImport.ts` cleans each file, recolors it to `currentColor`, and inserts the result as elements, never as markup. Files over 200 KB are skipped unread, and sources with more than 2000 elements are refused. Keep these limits, and never insert SVG with `innerHTML`.

## Trigger matching

`src/editor/matcher.ts` builds a trie of triggers once per settings change. `matchAt` returns the longest match, so `!!!` never parses as `!!` plus `!`.

`matchListLine` anchors the lookup right after any `>` quote markers, the list bullet, and an optional task checkbox with any one-character status (`[ ]`, `[x]`, `[/]`). A trigger later in the line can never match, which is the false match the original plugin had (its issue #67). The anchor needs no `syntaxTree` walk. A trigger must be followed by whitespace or the end of the line, so `!!!!` and `!hello` don't match.

Live Preview also skips a match whose trigger the syntax tree puts in a code block or a `%%` comment, since Reading view renders no list there. This runs only on lines that matched. The view plugin rebuilds when the tree changes, because the parser can finish visible lines after they are shown.

## Marker autocomplete

`src/editor/markerSuggest.ts` is an `EditorSuggest` that opens when the text right after a list prefix starts with the autocomplete key (`;` by default), as in `- ;urg`. A space closes it. Obsidian shows one suggestion list at a time, from the first plugin whose `onTrigger` returns a match, so the default key is narrow and avoids a bare bullet and characters other plugins use (`!`, `@`, `:`, `/`, `[`, `>`). Settings only reject an empty key, a space, or more than one character, so a user can still pick one of these.

The list stays closed while the text after the bullet, up to the cursor, is exactly an enabled trigger. Otherwise the open list takes Enter and Tab: with key `!`, Enter after `- !!` would swap in a marker instead of starting a new bullet. The rule applies to every key, so with key `;` and a custom trigger `;c`, `- ;c` stays closed too. Typing past a trigger opens the list again, as in `- !c`. With key `!`, `- !` never lists every marker; this is accepted.

`onTrigger` runs on every keystroke and cursor move. It reads one line, and only the anchored `LIST_PREFIX` regex and a `startsWith` run before the key is known to be there. Once the key is found, one trie walk (`matchAt`) checks the rule above. A call that stops before the key measured about 0.1 µs. Keep it that way: no `getValue()`, no suggestion work inside `onTrigger`.

Choosing a marker replaces the key, the query, and a trigger right after them in one `replaceRange`, so it is one undo step.

## Performance rules

The editor only inspects `view.visibleRanges`, so cost follows visible lines, not file size. What keeps it cheap today:

- `update()` returns early unless settings, the document, or the viewport changed, or a cursor move changed which triggers the selection touches.
- Lines whose first content character can't start a trigger skip the trie (`matchTriggerAt`).
- Decorations are built once per marker per settings object and reused on every line.
- `BadgeWidget.eq()` compares plain values, so CM6 keeps widget DOM nodes across rebuilds.

Don't add these without a profile that shows the need:

- Debouncing or throttling `update()`. CM6 already batches per frame, and a delay shows as typing lag.
- Logic keyed on file size. It duplicates the viewport limit or fights CM6's scheduling.
- Your own scheduling (`requestIdleCallback`, timers) in the editor or post-processor. Obsidian already schedules both.
- Caches for match results or decorations beyond the above. They add invalidation bugs.
- A `StateField` that maps decorations through changes. It is the next step only if a full rebuild of the visible lines shows up in profiles.

Targets from the original spec, on an M-series MacBook Air:

- 10k-line note with 200 marker lines scrolls without dropped frames at 60 fps.
- 50k-line note with nested lists and 5000 marker lines scrolls without dropped frames. This case decides whether the `StateField` is needed.
- Under 1 ms of plugin work per keystroke while typing.
- Changing one color re-renders in under 16 ms.

## Settings marker order

The order of `markers` in `data.json` is the order of the custom rows in settings and of custom markers in autocomplete. Autocomplete lists the built-in markers first, in the settings order. Matching ignores order, except that two markers with the same trigger resolve to the later one.

Custom rows sit in an Obsidian `type: "list"` group, which adds a drag handle to every row and reports moves through `onReorder`. Built-in rows and the creator row stay in groups of their own:

- The list has no per-row opt-out, so every row in it gets a handle.
- A drag counts only shown rows, while Alt+↑/↓ also counts rows hidden by `visible`. No row in the list may be hidden that way, or a keyboard move saves a different marker than the one moved.
- Obsidian hides a group whose rows are all hidden, heading included. While priority markers are off, the built-in rows are left out of the definitions instead of hidden, so the "Personalize Markers" heading and its "+" stay.
- The list is emitted even while empty (hidden with `visible`), so the creator group after it keeps its key. Obsidian keys groups without a heading by position.

`onReorder` indices index the custom ids as that render showed them. `reorderCustom` turns them into the moved id and its new place, then `orderCustomMarkers` applies that order by id: a marker created since goes last, a deleted one is skipped, and built-in entries keep their array slots. The tab then redraws right away, without restoring the scroll position: a drag has already moved the row, and Alt+↑/↓ focuses and scrolls to the row at the new index as soon as `onReorder` returns.

Obsidian takes a drag's start index at pointerdown but calls the `onReorder` of the latest render at drop. So while a drag handle is pressed, the tab holds back redraws (from a delete finishing, a new marker saving, a theme switch) and runs them after the drop.

A move saves through `updateSettingsSoon`, which applies it in memory at once and writes `data.json` 400 ms after the last move, so holding Alt+↓ doesn't write and reconfigure editors on every key repeat. Obsidian's vault adapters queue writes in call order, so overlapping saves can't land out of order.

A row edit that can't be saved yet (empty, or a taken trigger or label) is kept per marker id until the tab closes, so a redraw shows it again instead of the saved values. The rejected field gets a red border until it is edited, and a notice says why. An empty field shows the border only while not focused. The creator shows no notice while a field is empty. Once one field has text, the empty one gets the border.

While a row is dragged, Obsidian draws a copy of it in `.drag-reorder-ghost` on `<body>`, outside `#markr-settings`. Row rules in `styles.css` that are scoped by the tab id also list that copy, or it loses its colors and layout mid-drag.

Custom list rows use the marker id as their `name`, because Obsidian keys list rows by name and labels saved before the uniqueness check can repeat. New and changed labels must be unique, ignoring case, built-in labels included.

## Notices

Every notice goes through `notify()` in `src/notices.ts`, with its text in `NOTICES` there: sentence case, no final period. `notify()` prefixes it with `Markr: `, since a notice shows away from the field or command that caused it. `notify()` skips a message that is still on screen, so leaving a field twice with the same mistake shows it once. Validation messages that end up in a notice, such as `makeTrigger`'s errors and `autocompleteKeyError`, take their text from `NOTICES` too.

Setting descriptions stay fixed. A field's error shows as a red border while typing and as a notice once the field is left, never in place of the description.

## Commands

`src/commands.ts` registers:

- `apply-p1`, `apply-p2`, `apply-p3`
- `cycle-priority`
- `remove`
- `apply-custom-<marker id>`, one per custom marker, synced when markers are added, removed, or renamed

Command IDs end up in users' hotkey settings. Never rename one.

Apply replaces an existing marker on the line and otherwise inserts the trigger after the bullet. It never toggles. Only the trigger range is rewritten with `replaceRange`, and the cursor moves by the length difference so it stays on the same text.
