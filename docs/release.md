# Releasing

Steps from a merged `main` to a published release. Obsidian installs the newest release whose `minAppVersion` the app meets, looked up in `versions.json`, so an older app keeps getting the last release that supports it.

## Before

- `main` is pulled, the working tree is clean, and CI is green on the last commit. `npm version` refuses to run on a dirty tree.
- `npm run build`, `npm run lint` and `npm run lint:scanner` are clean.
- In Dev-Local, after `npm run build` and `obsidian plugin:reload id=markr`, check:
  - Live Preview and Reading view.
  - The settings tab in Light and Dark Mode.
  - Phone emulation (`obsidian dev:mobile on`).
- If the release changes how marker colors are stored, read or reset, run `docs/upgrade-cases.md`.
- If it changes what the README images show, update them per `docs/preview-images.md`.
- If it uses an Obsidian API newer than `minAppVersion` in `manifest.json`, raise `minAppVersion` before the bump. `version-bump.mjs` copies it into `versions.json`.
- Draft the release notes (below).

## Release

```bash
npm version patch   # fixes only
npm version minor   # new features
npm version major   # breaking changes
```

`npm version` does all of this:

1. Bumps `package.json`.
2. Runs `version-bump.mjs`, which sets the version in `manifest.json` and adds it to `versions.json` with the current `minAppVersion`.
3. Commits those files.
4. Tags the commit with the bare version, without a leading `v`.
5. Pushes the commit and the tag (`postversion`).

The tag starts `.github/workflows/release.yml`. It builds, attests `main.js` and `styles.css`, and publishes a GitHub release with `main.js`, `manifest.json` and `styles.css`.

## Release notes

The workflow publishes generated notes. Replace them with hand-written notes in the style of earlier releases, such as 0.6.2 and 0.7.0:

- One `##` section per area a user notices: a feature name, **Settings**, **Personalize Markers**. Then **Fixes**, **Compatibility**, **Docs** and **Maintenance**, in that order. Leave out sections with no entries.
- One bullet per change, written for users: what changed and what they now see. No period at the end.
- Setting and UI names in bold, spelled as in Obsidian, such as **Autocomplete key**.
- Issue numbers in parentheses, such as (#9).
- Numbers where they help, such as "44 ms instead of 107 ms with 150 markers".
- End with the **Full Changelog** compare link the generated notes include.

```bash
gh release edit <version> --notes-file notes.md
```

## After

- The release is tagged with the bare version and has `main.js`, `manifest.json` and `styles.css` attached.
- The community plugin scanner's report for `main` shows no new findings. It can report what neither lint script does (see `AGENTS.md`, Linting).
- In a vault with the previous version, **Settings → Community plugins → Check for updates** offers the new version, and it installs and loads.
