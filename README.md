# Lectora — GitHub Pages edition (v1)

A dependency-free static reader using the existing Supabase project. No build command, npm install, paid Bubble tools, or custom server is required.

## Included

- Library: real works and chapters, a Continue reading shelf, card/list views, search, level and genre filters, counts and completion.
- Reader: bookmarkable work/chapter URLs, ordered chapter navigation, aligned Russian–English paragraphs, Russian-only, English-only and reveal modes, Study mode (reveals English and the paragraph’s key vocabulary notes), font size and background controls in a toolbar that hides when scrolling down and reappears on scroll up or tap; chapter reading progress.
- Vocabulary: tap Russian words for English meanings from a compact OpenRussian dictionary index; save or cancel in an in-page popup. View and remove saved words.
- Notes per chapter and chapter-completion progress stored in the browser.
- Profile: local reading preferences and progress.
- Library studio: read-only catalog overview and duplicate paragraph position warnings. Edit the existing data in Supabase, not in this version.

User accounts, cross-device synchronization and content editing are future features. Local preferences, words and notes are stored in localStorage. They are not written to Supabase or sent to GitHub. Different browsers have different local data.

## Open on your computer

Extract the ZIP. Start a local static server from the extracted directory:

```sh
python -m http.server 8000
```

Open `http://localhost:8000`. Internet access is required because the content is fetched live from Supabase. Opening `index.html` as a file will not work reliably with ES modules.

## Publish to GitHub Pages

1. Create a GitHub repository (suggested name: `lectora`); the free GitHub Pages plan uses a public repository. Commit the files in this folder to its root, including `.nojekyll`.
2. Settings → Pages → Build and deployment → Deploy from a branch.
3. Choose `main` and `/ (root)`, then Save.
4. Open the published site shown under Pages. The URL normally looks like `https://YOUR-USERNAME.github.io/lectora/`.

Hash-based routes work automatically with static hosting and retain exact chapter IDs in bookmarks.

## Supabase

The frontend uses only the supplied publishable browser key. All database traffic is read-only GET requests. Confirm RLS policies grant only the needed public read access for the literary tables and do not expose private data. Never use a secret or service-role key in the browser. The URL and publishable key are configured in `config.js`. Free Supabase projects can pause after inactivity; restore the project in its dashboard if necessary.

The reader filters paragraphs by both work_id and chapter_id, sorts by paragraph_order and id, and refuses a chapter ID that does not belong to the requested work. Repeated positions are not merged or deleted: a warning is shown and all records remain visible. Corrections directly in Supabase appear the next time a chapter is loaded or refreshed.

The app contains no embedded copy of the books, accounts or private notes. The separate English-only dictionary is an attributed, compact static index served from GitHub Pages, with no Supabase storage usage. See DICTIONARY-ATTRIBUTION.md for provenance, licensing and reproducibility. Make sure the text and translation editions and public read permission are suitable for publication before enabling a public website. GitHub Pages is suitable for a noncommercial project; if you turn Lectora into a paid service, choose a host that supports that use.

