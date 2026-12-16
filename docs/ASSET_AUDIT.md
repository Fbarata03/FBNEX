# Asset audit (Phase 01)

Date: 2026-12-13. Nothing was deleted in Phase 01; this report is the evidence for a later clean-up.

**Clean-up done on 2026-12-16:** the website lives only in `apps/site/` (with its used assets and icon credits). The root copies (`index.html`, legal pages, `js/`, `favicon.svg`, `share.jpg`), `_old/` and the 1605-file kit under `assets/` were removed; they remain in the git history. The paths below describe the layout at the time of the audit.

## How it was measured

1. The site was served locally (a static Node server that logged every request) and loaded in headless Chrome at 1440x900 and 390x844, scrolling the whole page so every lazy part ran.
2. Every unique request was recorded: **44 requests, all `200`**, none missing.
3. The scripts that load files at runtime were read for conditional loads (`import()`, `new URL()`), so a file the page could load under other conditions is not called unused.

## Used by the live page (keep: 42 files under `assets/`, about 0.6 MB)

```
assets/backgrounds/backgrounds.css
assets/backgrounds/backgrounds.js
assets/diagrams/diagram.css
assets/diagrams/diagram.js
assets/diagrams/mount.js
assets/icons/docker.svg
assets/icons/github.svg
assets/icons/go.svg
assets/icons/icon.css
assets/icons/nodejs.svg
assets/icons/postgres.svg
assets/icons/python.svg
assets/icons/redis.svg
assets/icons/ui-globe.svg
assets/icons/ui-server.svg
assets/layout/layout.css
assets/layout/layout.js
assets/moments/lib.js
assets/moments/liquid-type/moment.css
assets/moments/liquid-type/moment.js
assets/moments/moments.js
assets/motion/motion.css
assets/motion/motion.js
assets/system.css
assets/system.js
assets/ui/base.css
assets/ui/cards.css
assets/ui/icons/docker.svg
assets/ui/icons/github.svg
assets/ui/icons/nodejs.svg
assets/ui/icons/npm.svg
assets/ui/notify/fragment.css
assets/ui/notify/fragment.js
assets/ui/pipeline-board/fragment.css
assets/ui/pipeline-board/fragment.js
assets/ui/terminal-run/fragment.css
assets/ui/terminal-run/fragment.js
assets/ui/toggles/fragment.css
assets/ui/toggles/fragment.js
assets/ui/ui.js
assets/ui/window/fragment.css
assets/ui/window/fragment.js
```

Plus, at the root: `index.html`, `favicon.svg`, `share.jpg` (social preview image; it was referenced but missing, now added).

## Loadable by code, not by the current page (keep until the page is frozen)

| File | Loaded when |
|---|---|
| `assets/effects/fx.js` and `assets/effects/*` | an element has `data-fx` (the page has none) |
| `assets/diagrams/presets.json` | a diagram names a preset instead of inline JSON (the page uses inline JSON) |
| `assets/ui/*/meta.json`, `assets/ui/*/fragment.html` | an element has `data-ui-load` (the page has none) |
| `assets/moments/<other ids>/` | another moment is set with `data-moment` (the page uses `liquid-type` only) |

## Not used: development kit, demos and libraries (safe to remove from the production site)

These come from the design kit used to build the page. They are demos, labs, check scripts and media libraries. The page never requests them and no used script imports them.

| Folder | Files | Size | What it is |
|---|---:|---:|---|
| `assets/photos/` (unused part) | 67 | 11831 KB | see below |
| `assets/objects/` (unused part) | 122 | 6169 KB | see below |
| `assets/layout/` (unused part) | 39 | 4989 KB | see below |
| `assets/scenes/` (unused part) | 61 | 3010 KB | see below |
| `assets/moments/` (unused part) | 86 | 2225 KB | see below |
| `assets/components/` (unused part) | 87 | 573 KB | see below |
| `assets/effects/` (unused part) | 56 | 541 KB | see below |
| `assets/icons/` (unused part) | 933 | 408 KB | see below |
| `assets/ui/` (unused part) | 100 | 366 KB | see below |
| `assets/backgrounds/` (unused part) | 5 | 97 KB | see below |
| `assets/diagrams/` (unused part) | 3 | 51 KB | see below |
| `assets/motion/` (unused part) | 3 | 38 KB | see below |
| `assets/starter.html` | 1 | 35 KB | kit page template |

What each holds: `photos/img` stock photo library (12 MB), `objects/` 3D product renders and prints, `layout/img` + `layout/hero-*.html` hero demos, `scenes/` and `moments/_demo` scroll-scene demos, `components/fx-*` effect components, `effects/` WebGL shader grounds, `icons/demo` an icon catalogue (929 files), `ui/<unused fragments>` and `ui/_lab`, `*/demo.html`, `*/lab.html`, `*/check.mjs` dev tools.

Total not requested by the page: **1563 files, about 31 MB** (of 37 MB).

## Licence and credit files (always keep)

- `assets/icons/icons-credits.json`
- `assets/ui/icons/icons-credits.json`
- `assets/icons/demo/icons-credits.json`
- `assets/layout/img/credits.json`
- `assets/moments/_demo/credits.json`
- `assets/scenes/_demo/credits.json`

The icons in use (GitHub, Docker, Node.js, npm, Postgres, Redis, Python, Go) are brand marks; their sources are in the two `icons-credits.json` files above, which stay with the icons.

## Recommended clean-up (Phase 02, after review)

1. Move the website to `apps/site/` keeping only the used files above, the "loadable" files the team wants to keep, and every credits file.
2. Delete the unused development kit from the production folder; keep it out of the repository (it can be re-copied from the kit when a page needs a part).
3. Re-run the same request capture after the move and compare: the list must match.
