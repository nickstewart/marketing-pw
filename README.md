# Beer tasting

A small offline web app (PWA) for tasting and scoring alcohol-free beers.
Live at **https://marketing.paddyswater.com/**.

Plain HTML, CSS and JavaScript. No build step and no dependencies.

## Install on iPhone

Open the address in Safari, tap **Share → Add to Home Screen**. It then opens
full screen and works offline.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page shell |
| `styles.css` | Styles, with light and dark mode |
| `app.js` | All app logic |
| `beers.json` | Seed list of beers |
| `manifest.webmanifest` | PWA settings |
| `service-worker.js` | Offline cache |
| `icons/` | App icons |
| `CNAME` | Custom domain for GitHub Pages |

## Adding beers to the seed list

Add an entry to `beers.json` with a new, unique `id` (for example
`brewery-name--beer-name`). Never change or reuse an existing `id`: scores on
the phone are linked to it. Blank fields are `null` (numbers) or `""` (text).
`buyAgain` is `"yes"`, `"maybe"`, `"no"` or `""`.

Scores on the phone are never overwritten by `beers.json`: anything saved on
the phone wins. Beers can also be added in the app (**Add beer**) without
editing any code.

## Releasing changes

When you change any app file, also change `CACHE_VERSION` at the top of
`service-worker.js` (for example to today's date). The app always tries the
network first, so an online phone gets the new files on the next launch
anyway; the version bump also clears the old offline copy.

Changes to `beers.json` need no version bump: the app checks for a newer
list each time it is opened or brought back to the front, and redraws the
list if anything changed.

## Backups

Scores live only in the phone's browser storage. Use the **Backup** tab now and
then to export a JSON file (or copy the text) so nothing is lost if Safari's
data is cleared.
