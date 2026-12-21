# Calculator Worlds

Free online calculators, converters and generators. Express + EJS for local development, built to plain static files for hosting. The live site is on Vercel: https://calculator-worlds.vercel.app

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000, CMS at /admin/
```

If port 3000 is busy, start it on another port: `PORT=3001 npm run dev` (PowerShell: `$env:PORT=3001; npm run dev`).

## Build the static site

```bash
npm run build                      # output in ./dist
BASE_PATH=/my-folder npm run build # only if it will be served from a sub-folder
```

## Deploy

Vercel is connected to this repository. Pushing to `main` updates the live site.

## Project layout

- `data/tools.js` - tools, categories and nav links (edit this to add tools)
- `data/legal.js` - text of the Terms and Privacy pages (update it if the site starts using ads, analytics, cookies or another outside service)
- `lib/site.js` - list of pages (shared by the dev server and the build)
- `views/` - EJS templates and partials
- `public/` - CSS, JS (the calculator and each tool) and images; `public/js/vendor/` holds third-party code
- `lib/` - CMS and site code: `admin.js` (CMS routes), `entries.js` (drafts, publishing, history), `store.js` (media, categories, authors, settings), `public.js` (what the site shows)
- `views/admin/`, `public/admin/` - CMS screens, styles and scripts
- `scripts/migrate.js` - `npm run db:migrate`
- `api/blog.js` - Vercel function for `/blogs/` and `/media/`
- `api/admin.js` - Vercel function for the CMS at `/admin/`
- `lib/app.js` - the site and CMS as one Express app (used by `server.js` and `api/admin.js`)
- `server.js` - local dev server
- `build.js` - static site generator

# Calculator Worlds CMS

The content manager lives at `/admin/`, both on the live site and when you run the site locally. Both use the same database. The Overview shows your drafts, scheduled articles and recent activity, with links to every editor. Your existing blog posts, the info pages (About, Contact, Terms, Privacy, FAQs, How to Use) and the text under each tool are already in it, so you don't need to import anything.

## Setup

1. Copy `.env.local.example` to `.env.local`. Set `DATABASE_URL` to the site database, the same one the live site uses.
2. Set `CMS_ADMIN_PASSWORD` (at least 12 characters) and `CMS_SESSION_SECRET` (at least 32 characters) in `.env.local`. Generate each value separately with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. You sign in with the password. Keep both values private: `.env.local` is never committed. Changing the password signs everyone out.
3. Run `npm run db:migrate` to add the CMS tables and columns. Existing content is not changed. Running it again is safe.
4. Start the site with `npm run dev` and open `http://localhost:3000/admin/`.

If a setting is missing, the sign-in page says which one, and the CMS stays locked. After 5 wrong passwords, sign-in pauses for 15 minutes.

Optional settings: `SITE_TIME_ZONE` (default `Asia/Karachi`), `SITE_URL` (default `https://calculator-worlds.vercel.app`, used for canonical URLs and schema), and `VERCEL_DEPLOY_HOOK_URL` (see below).

## Running the CMS on Vercel

In the Vercel project (Settings → Environment Variables), add `DATABASE_URL`, `CMS_ADMIN_PASSWORD` and `CMS_SESSION_SECRET` for Production (and Preview if you use preview deployments), marked Sensitive, then redeploy. `api/admin.js` serves `/admin/`. Without the password and secret, the live sign-in page stays locked. Add `VERCEL_DEPLOY_HOOK_URL` too, so publishing pages, the homepage or the header & footer rebuilds the site.

## What reaches the live site, and when

- **Articles, categories, authors, tags, redirects and images** are read live from the database by the Vercel function. They update within about a minute of publishing. Scheduled articles appear on their own at their publish time.
- **Pages, tool page texts, the homepage stories and the header & footer** are built into the static site, so they reach the live site at the next deploy. To make that automatic, create a Deploy Hook in Vercel (Project → Settings → Git → Deploy Hooks) and put its URL in `VERCEL_DEPLOY_HOOK_URL` in `.env.local`. Publishing those items then starts a rebuild. Vercel needs `DATABASE_URL` in its environment variables at build time. If the database can't be read during a Vercel build, the build stops and the live site keeps its last version.
- The first time, push this code to `main` so the live site can read the new CMS content.

## Editing

- **Save draft** keeps your edits private. **Publish** updates the site. On an article that is already live, a saved draft doesn't change the public page until you choose **Publish changes**. The badge shows *Published · unpublished changes* while you have a draft. **Ctrl+S** saves a draft.
- **Schedule**: set a future publish date in the Details tab and publish. The article appears on its own at that time. Times use the site's time zone.
- **Changing an address**: if you edit the URL of a published article or page, the old address redirects to the new one when you publish.
- **Preview** opens the latest saved version in the real site template. **Edit** opens the editor. **More → Delete** removes the article or page from the site after you confirm. To reuse a deleted article's address, create a new entry with the same URL. The address stays unavailable until you publish the new entry. **More → Unpublish** takes it off the site but keeps it as a draft. **More → Discard unpublished changes** throws a draft away.
- **Content tab**: the visual editor has paragraph and Heading 2, 3 and 4 (H2–H4, also as quick buttons), plus bold, italic, underline, strike, links, bulleted and numbered lists, quotes, tables, images, embeds (YouTube, Vimeo, Google Maps), a divider line, and undo/redo. **HTML** switches to the source code. The title is the page's H1, so a pasted H1 becomes H2, and H5/H6 become H4. The editor shows the text only. The public page adds its own decoration, such as the bar above each H2. If an older post has formatting the visual editor can't show, it opens in HTML view so nothing is lost.
- **Images**: upload in **Media**, or use the editor's **Image** button to pick or upload one (JPG, PNG, WebP, GIF or AVIF, up to 4 MB). Edit the path and choose **Save path** to rename an image. Earlier paths keep working until you choose **Delete**, which removes the image and all its paths. Media shows where each image is used before you delete it. Images are stored in the database and served from `/media/`.
- **FAQs**: put each question on its own line with the answer underneath, and leave a blank line between pairs. The editor shows a preview and warns you about a question without an answer. Published FAQs appear under the content and also generate FAQPage JSON-LD.
- **SEO tab**: SEO title, meta description (also shown under an article's headline), canonical URL and noindex, with a Google preview. The whole site currently asks search engines not to index it (`siteNoindex` in `lib/site.js`). Per-page noindex matters once that is turned off.
- **Schema tab**: paste JSON-LD. It is checked as you type, and a whole `<script>` tag is accepted too. Published schema is added to the page's own Article and Breadcrumb schema. If you add your own FAQPage, it replaces the one made from the FAQs tab.
- **Related stories**: choose up to three stories by searching their title or URL, or leave it on **Automatic** (newest stories from the same category).
- **History**: every save is kept. **Load into editor** brings back an older version. Save or publish to keep it.
- **Tool pages**: the text and FAQs under each calculator are its page under **Pages**. A paragraph that is only bold text right before a heading shows as a small section label. The tool's title and the calculator itself are part of the site code. Tool pages can be unpublished but not deleted.
- **Homepage**: choose a Spotlight story and up to four Editor's Picks for the "From the Blog" section.
- **Header & footer**: controls the main menu and its dropdowns, the top bar links, footer columns, bottom links, contact email, address, tagline and social links. Use **Save draft** to keep edits private, then **Publish navigation** to apply them site-wide.
- **Categories, Authors**: names, URLs, descriptions and SEO text for category pages (`/blogs/category/…/`), and author photos, roles and bios (`/blogs/author/…/`). Tags are added in each article's Details tab.
- **Lists**: Articles and Pages show the newest item first, so anything you add appears at the top. Older posts follow by publish date.
