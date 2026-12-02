# Markr

![Markr preview](.github/assets/preview.png)

Trigger-based list and task markers for [Obsidian](https://obsidian.md). Type a trigger after a list bullet and the line gets a character or icon badge and a line tint, in Live Preview and Reading View. Inspired by [List Callouts](https://github.com/mgmeyers/obsidian-list-callouts) by mgmeyers.

**Why does this plugin exist?**

Not everything on a list deserves equal weight. I needed a real sense of priority, closer to the Eisenhower Matrix, for my own day-to-day workflow.

## Features

<p align="center">
  <img src=".github/assets/preview-settings-lightmode.png" alt="Marker settings in Light Mode" width="48%">
  &nbsp;
  <img src=".github/assets/preview-settings-darkmode.png" alt="Marker settings in Dark Mode" width="48%">
</p>

Each marker is fully configurable. Set its trigger, label, icon (built-in [Lucide](https://lucide.dev) or an SVG from your vault), line color, and badge color independently.

### Defaults

- **Priority Markers Built In**: `!`, `!!` and `!!!` work with zero setup. Toggle them on or off anytime
- **Automatic Colors**: the line tint is a soft shade of the icon color, and new markers use your theme's text color until you pick one. Turn off **Automatic background tint** for a neutral grey instead
- **Light and Dark Mode**: every marker works in both. Dark Mode uses your Light Mode colors until you pick its own
- **Theme-Safe**: no hardcoded colors, works with any theme

### Editor

- **Reveal Trigger at Cursor**: the raw trigger shows only while the cursor is on it or right next to it. Everywhere else you see the badge
- **Tooltips** (off by default): hover a badge to see the marker's label
- **Autocomplete** (off by default): type `;` right after a list bullet and pick a marker by name, in your marker order. Keep typing to filter. Turn it on with **Autocomplete while typing**, and change the `;` with **Autocomplete key**
- **Command Palette**: apply, remove and cycle markers without touching the trigger text, or open the settings
- **Hotkeys**: assign a shortcut to any custom marker from its settings row

### Personalize Markers

- **Any Trigger**: up to 32 characters after a list bullet become a colored badge with line tint. Add as many markers as you like
- **Custom Icons**: pick from Obsidian's built-in icons or, on desktop, SVG files from your vault. Vault icons take the marker's color, follow edits and renames, and have scripts and links stripped. On mobile they show once the files sync
- **Colors per Mode**: settings edit the colors of the mode Obsidian is in. The reset button clears the line and badge color you picked and keeps the icon color
- **Drag to Reorder**: drag a custom marker by its handle, or move it with Alt+↑/↓. Built-in markers stay on top

## Install

**Obsidian Community:**

1. Open [Markr on Obsidian Community](https://community.obsidian.md/plugins/markr).
2. Select **Add to Obsidian**. Obsidian opens on Markr's plugin page.
3. Install and enable Markr.

**Community Plugins Store:**

1. Open **Settings → Community plugins → Browse**.
2. Search for **Markr** and install.

**Manual:**

1. Download `main.js`, `styles.css`, and `manifest.json` from the [latest release](https://github.com/visua1hue/obsidian-markr/releases/latest).
2. Copy the files to `<vault>/.obsidian/plugins/markr/`.
3. Enable Markr in **Settings → Community plugins**.

## Bugs and Requests

Markr is actively maintained. Found a bug or missing something? Open an issue:

- [Report a bug](https://github.com/visua1hue/obsidian-markr/issues/new?template=bug_report.yml)
- [Request a feature](https://github.com/visua1hue/obsidian-markr/issues/new?template=feature_request.yml)

## License

[MIT](LICENSE)
