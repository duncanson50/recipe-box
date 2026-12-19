# Recipe box

All my saved recipes in one place: search, sort, tag, and get ideas for what to cook.

## Using it

- **On the web:** https://duncanson50.github.io/recipe-box/ (once GitHub Pages is turned on)
- **On a phone:** open that link, then choose **Add to Home Screen** (iPhone: Share button; Android: the three-dot menu).

## Where recipes are saved

For now, recipes are saved on the device you add them on. A shared online database (Supabase) is the next step, so the same recipes show up on your phone and computer.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The app itself |
| `local-store.js` | Saves recipes on this device |
| `manifest.webmanifest`, `icons/` | Name and icon for the phone home screen |
| `sw.js` | Lets the app open with no internet connection |
| `seed/recipes.json`, `photos/` | Recipes brought over from the Claude version, loaded once on each device |

Changes are made with Claude and reviewed here before they go live.
