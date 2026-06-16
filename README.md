# JSON Diff

A zero-dependency, browser-based tool for comparing two JSON documents and seeing exactly what changed. Paste an original and a changed document side by side, hit **Compare**, and get a colour-coded structural diff — additions, removals, and changes — right in the page.

Everything runs locally in your browser. Nothing is uploaded.

## Features

- **Structural diff** — compares by object key and array index, recursing through nested objects and arrays.
- **Word-level highlighting** — when a string value changes, the differing words are highlighted inline (LCS-based token diff) instead of replacing the whole value.
- **Change summary** — running counts of added, removed, changed, and unchanged fields.
- **Show/hide unchanged** — toggle to focus only on what differs.
- **Live validation** — each pane validates JSON as you type and reports parse errors.
- **Auto pretty-print** — pasted or edited JSON is reformatted automatically on paste and on blur.
- **Quick actions** — Swap the two sides, load Sample data, or Clear both panes.
- **Keyboard shortcut** — <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Enter</kbd> to compare.

## Usage

No build step, no install, no server required.

1. Open `index.html` in any modern browser (double-click it, or serve the folder statically).
2. Paste your original JSON in the left pane and the changed JSON in the right pane.
3. Press **Compare** (or <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Enter</kbd>).

Click **Sample** to load example data if you just want to see how it works.

## How it works

- The diff engine (`buildLines` in `app.js`) walks both parsed trees together, producing a flat list of render nodes. Whole subtrees are marked added or removed when a key or index exists on only one side; matching leaves are compared with a deep-equality check.
- Changed string values are diffed token-by-token using a classic longest-common-subsequence algorithm (`wordDiff`), so only the words that actually changed are highlighted.
- Rendering is plain DOM manipulation — no framework.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page markup and layout |
| `app.js` | Diff engine, rendering, and UI behaviour |
| `styles.css` | Styling |

## Notes & limitations

- Array comparison is positional (by index). Reordered array elements are reported as changes rather than moves.
- Object keys are compared by name; key order does not affect the result.

## License

Released under the [MIT License](LICENSE).
