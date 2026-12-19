# Recipe box

All my saved recipes in one place: search, sort, tag, and get ideas for what to cook.

## Using it

- **On the web:** https://duncanson50.github.io/recipe-box/ (once GitHub Pages is turned on)
- **On a phone:** open that link, then choose **Add to Home Screen** (iPhone: Share button; Android: the three-dot menu).

## Where recipes are saved

Recipes live in one shared recipe box in Supabase, so they sync across every phone and computer that signs in. Only emails on the member list (the `members` table) can open it. A copy stays on each device so the app opens without a signal.

To set up the database, paste `supabase/setup.sql` into Supabase's SQL Editor and run it, with the real emails in the member list at the bottom. To add someone later, add their email to the `members` table in Supabase's Table Editor.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The app itself |
| `store.js` | Sign-in and syncing with the shared recipe box |
| `vendor/supabase.js` | Supabase's own code for talking to the database (v2.120.1) |
| `supabase/setup.sql` | One-time database setup |
| `supabase/functions/fetch-recipe/` | Helper that reads full recipes from website links (deployed in Supabase under Edge Functions) |
| `manifest.webmanifest`, `icons/` | Name and icon for the phone home screen |
| `sw.js` | Lets the app open with no internet connection |
| `seed/recipes.json`, `photos/` | Recipes brought over from the Claude version, loaded once on each device |

Changes are made with Claude and reviewed here before they go live.
