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

Reading view (`src/reading/postProcessor.ts`) wraps each marked item's own label run in one `.mr-rv-row`. The tint never spills into nested lists or continuation paragraphs. Live Preview is the reference look, so align Reading view to it, not the other way round.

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

`matchListLine` anchors the lookup right after the list bullet and an optional task checkbox. A trigger later in the line can never match, which is the false match the original plugin had (its issue #67). This needs no `syntaxTree` walk. A trigger must be followed by whitespace or the end of the line, so `!!!!` and `!hello` don't match.

## Marker autocomplete

`src/editor/markerSuggest.ts` is an `EditorSuggest` that opens when the text right after a list prefix starts with the autocomplete key (`;` by default), as in `- ;urg`. A space closes it. Obsidian shows one suggestion list at a time, from the first plugin whose `onTrigger` returns a match, so the key stays narrow and never claims a bare bullet or a character other plugins use (`!`, `@`, `:`, `/`, `[`, `>`).

`onTrigger` runs on every keystroke and cursor move. It reads one line, and only the anchored `LIST_PREFIX` regex and a `startsWith` run before the key is known to be there. Measured at about 0.1 µs per call. Keep it that way: no `getValue()`, no suggestion work inside `onTrigger`.

Choosing a marker replaces the key, the query, and a trigger right after them in one `replaceRange`, so it is one undo step.

## Performance rules

The editor only inspects `view.visibleRanges`, so cost follows visible lines, not file size. What keeps it cheap today:

- `update()` returns early unless settings, the document, or the viewport changed, or a cursor move changed which triggers the selection touches.
- Lines whose first content character can't start a trigger skip the trie (`firstCharSet`).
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

## Commands

`src/commands.ts` registers:

- `apply-p1`, `apply-p2`, `apply-p3`
- `cycle-priority`
- `remove`
- `apply-custom-<marker id>`, one per custom marker, synced when markers are added, removed, or renamed

Command IDs end up in users' hotkey settings. Never rename one.

Apply replaces an existing marker on the line and otherwise inserts the trigger after the bullet. It never toggles. Only the trigger range is rewritten with `replaceRange`, and the cursor moves by the length difference so it stays on the same text.
