# Tabbycat

A local-first guitar songbook for plain-text tabs, chords, lyrics, transposition, stage mode, and auto-scroll.

## Workflow

1. Export or AirDrop a plain-text tab/chord sheet to your Mac.
2. Open Tabbycat and import/drop the `.txt` file, or point Folder Watch at Downloads.
3. Confirm title, artist, key, and capo.
4. Use Stage Mode, transposition, font sizing, and auto-scroll while you play.

## Principles

- Plain guitarist text is the native format; no ChordPro conversion is required.
- Imported songs stay local unless you explicitly export a JSON backup.
- Folder Watch only reads locations permitted to the app.
- Guitar tab blocks are preserved; recognized chord-only lines can be transposed.
- Packaging work must preserve accepted product behavior rather than quietly redesigning the app.

## Web build

Tabbycat remains usable as a static web app.

```sh
npm install
npm run dev
```

The browser build keeps the existing File System Access API Folder Watch when the browser supports it.

## Desktop build

The Mac desktop edition uses Tauri 2. Normal users should open `Tabbycat.app`; Node, Rust, npm commands and Tauri are development concerns only.

For development:

```sh
npm install
npm run desktop:dev
```

To create a local `.app` / DMG candidate on macOS:

```sh
npm run desktop:build
```

The desktop build replaces the browser Folder Watch workaround with a native folder picker and filesystem watcher while keeping the same TXT import pipeline.

See `DEVELOPMENT.md` for the repeatable development/release process and `ACCEPTANCE.md` for the pre-release checklist.

## Desktop v0.2 migration rule

The first desktop packaging pass deliberately preserves the existing song store and JSON backup/import contract. Moving canonical song persistence to explicit Tauri app-data storage is a later migration and must include backup, verification and rollback protection rather than silently replacing existing data.

## Live site

tabbycat-one.vercel.app serves the files in this repository's root directly: `index.html`, `styles.css`, `web-polish.css`, `pack-bridge.js`, `main.js`, `watch.js`, `web-polish.js`, `link-import.js` and `hear.js`. The earlier loader, which pulled one pinned commit from jsDelivr, is retired, so there is one version of Tabbycat: this branch. `vercel.json` keeps it that way: `npm run build` is only for the desktop app, and running it for the website drops every script.

## Sharing songs by link

A link ending in `#tbpack=` followed by base64url JSON (`{"id": "...", "songs": [...]}`) adds those songs to whoever opens it. Re-sending a pack with the same id replaces only the songs from that pack.

## Importing one chart by link

`https://tabbycat-one.vercel.app/#import=<URL-encoded chart text>` saves a plain-text chart and opens it. The Tabbycat iOS Shortcut uses this. The same title and artist updates the existing song; if that song was edited by hand, Tabbycat asks first. Text without a `Title:` line or any chords goes to the import dialog instead of being saved.

## Hear a song (iPhone and iPad)

`hear.js` adds a Hear button that starts an iOS Shortcut named exactly `Tabbycat`. The Shortcut recognizes the song playing, has AI write a chart, and opens the import link above. To offer it to everyone, put the Shortcut's iCloud share link in `SHORTCUT_LINK`. Until then the button only appears on devices where the Shortcut has already delivered a song. Charts that arrive this way are labelled as AI guesses until they are edited or marked "Sounds right".
