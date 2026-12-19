# Pagelark

Short illustrated stories, read page by page on a phone. The first pages of every story are free; the admin chooses where the paid part starts. Payments are **test-only** for now.

The whole thing is a static site (HTML, CSS, plain JavaScript modules, no build step) that runs on GitHub Pages. The admin («мастерская») lives on the same site at `/admin/` and publishes by committing files to the GitHub repository straight from the browser.

## Run it locally

Needs Node 20 or newer.

```sh
npm install          # only playwright-core, for the browser tests
npm run dev          # site on http://127.0.0.1:4817, mock GitHub API on :4818
npm run dev:fixtures # the same, with a demo library of 11 stories served from memory
```

`data/` holds whatever the owner has published from the live admin; a repository with no `data/catalog.json` entries shows an empty shelf. `npm run dev:fixtures` replaces `data/` and `media/` with the fixture library from `tests/fixtures/` in memory only; nothing is written to disk, and the fixtures are never published. The tests and the screenshots serve three sites from those fixtures — an empty catalog, one story, and the full library of eleven — so neither depends on what has been published.

- Reader: <http://127.0.0.1:4817/>
- Admin: <http://127.0.0.1:4817/admin/>

To try publishing locally, open **Публикация** in the admin and fill in owner `owner`, repository `pagelark`, branch `main`, any token (for example `test`), then open **Для проверки** and set the API address to `http://127.0.0.1:4818`. The mock keeps a small git object store in memory and records each commit; it never talks to GitHub.

Any static server works for the reader alone (`npx serve .`, `python3 -m http.server`), since everything is relative paths and hash routes.

## Tests

```sh
npm test             # unit tests: paywall, progress, purchases, catalog, page format,
                     # site build, publish diff/commit against the mock, i18n, backups
npm run e2e          # real browser: read free pages, hit the paywall, test-buy, continue;
                     # one-story site: the whole-story shelf and the drawn placeholder cover;
                     # admin: create a story, add pages and an image, publish to the mock,
                     # readiness, empty pages and the phone's one-pane-at-a-time layout
npm run screens      # screenshots (empty, one story and the fixture library; the workshop in
                     # both themes and both languages; 390/360/1280) into
                     # ~/Downloads/claude-2026-12-20/pagelark-v4 (or a given folder)
```

The browser tests use `playwright-core` with an already installed Chromium. If none is found, set `PLAYWRIGHT_CHROMIUM=/path/to/chrome` or run `npx playwright install chromium`.

## What is where

```
index.html            reader (home shelves, catalog with filters, title page, reader, paywall, library)
admin/index.html      the workshop (admin)
css/                  base.css (tokens, dot gauge, placeholder cover, buttons), reader.css, admin.css
js/core/              shared logic without DOM: paywall, progress, payments, catalog,
                      page text format, site build, publish (GitHub Git Data API), zip, i18n
js/reader/app.js      reader UI
js/admin/             admin UI, IndexedDB storage, image compression
data/catalog.json     published catalog (written by the admin)
data/stories/*.json   one file per published story
media/                images written by publishing (uploads become WebP); absent until then
fonts/                Literata and Onest, self-hosted (SIL Open Font License)
dev/                  local server and mock GitHub API
tests/                unit tests and browser tests
tests/fixtures/       demo library for tests and screenshots (never shipped)
```

## Story format

A story is linear: a list of pages, each with text and an optional image.

Page text is plain text with a few marks:

- empty line: new paragraph
- a line starting with `— ` (or `- `): a line of dialogue
- `**bold**`, `*italic*`
- `* * *` on its own line: scene break

A story with no cover picture is not left blank: the reader and the admin draw one from the story's own colour, the house dot field and the title's initials.

Each story also has a **type** (Рассказ, Повесть or Роман, shown as a badge on its cover), a **«В Популярном»** checkbox that puts it on the home page's Popular shelf, and a first-publish date kept automatically; the New shelf sorts by it and the Updated shelf shows stories edited at least a day after that.

`freeUntil` is the number of free pages. `freeUntil: 4` means pages 1–4 are free and the paywall stands before page 5. A price of 0, or `freeUntil` equal to the page count, makes the story free.

## Publishing

The **Опубликовать** button:

1. builds the site files from the stories marked «На сайте»: `data/catalog.json`, `data/stories/<slug>.json` and every image they use;
2. reads the branch and its file tree from GitHub and compares by git blob hash, so only changed files are uploaded;
3. uploads the changed files as blobs, builds one tree (with deletions for stories that were unpublished or removed), creates **one commit** and moves the branch to it.

Before you publish, the workshop shows every story that will appear with its cover, page count and free/paid gauge, and warns about pages with nothing written on them — a warning, never a block. Only `data/` and `media/` are ever touched. The site code itself (HTML, CSS, JS) is pushed once with git, see below. If somebody else pushes to the branch in the middle of a publish, the branch update is refused and the admin asks you to check again; nothing is overwritten.

**Загрузить с сайта** reads the published catalog, stories and images back into the admin. Use it to move work to another browser or computer (drafts are not on the site; move those with **Резервная копия**, a JSON or ZIP file of the whole library including drafts and images).

### Going live: steps for the owner

1. **Create a repository** on GitHub, for example `pagelark` (public, because GitHub Pages on a free account needs a public repository).
2. **Push this folder** to it:
   ```sh
   cd ~/JobProjects/pagelark
   git add -A && git commit -m "Pagelark"
   git branch -M main
   git remote add origin https://github.com/<you>/pagelark.git
   git push -u origin main
   ```
3. **Enable Pages**: repository → Settings → Pages → Source «Deploy from a branch» → branch `main`, folder `/ (root)` → Save. After a minute the site is at `https://<you>.github.io/pagelark/`.
4. **Make a fine-grained token**: GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.
   - Repository access: **Only select repositories** → this repository.
   - Permissions → Repository permissions → **Contents: Read and write**. Nothing else (Metadata: Read-only is added automatically).
   - Pick an expiry you are comfortable with.
5. Open `https://<you>.github.io/pagelark/admin/`, go to **Публикация**, enter owner, repository, branch `main`, paste the token, press **Проверить изменения**, then **Опубликовать**. Pages rebuilds the site in a minute or two.

## Security, said plainly

- **There is no login on GitHub Pages.** Anyone who knows the address can open `/admin/`. What protects the site is the GitHub token: without it nobody can change anything. The reader never links to the admin, and the admin page asks search engines not to index it, but it is not secret.
- **The token stays in that one browser** (localStorage). It is never written into the repository, the code, or the backups. Do not paste it on a shared computer; use **Забыть токен** when done, and revoke it on GitHub if a device is lost. A token limited to one repository and to Contents can at worst change that repository's files.
- **The paywall is not real protection.** On a static site the paid pages are ordinary JSON files anyone can download (`data/stories/<slug>.json`). The reader simply chooses not to show them until a (test) purchase is recorded in the browser's localStorage, and clearing site data or opening the JSON directly gets around it. That is fine for test payments, not for real money.

## Real payments later

The payment code already sits behind a small provider interface (`js/core/payments.js`): a provider has `purchase({ slug, title, price, currency })` and returns `paid`, `cancelled` or `failed`. To take real money the paid pages must stop being public files, which means adding a small server. Options, from least to most work:

1. **Payment links + a tiny serverless function** (Stripe Payment Links, LemonSqueezy, Paddle): the function receives the payment webhook, and serves the paid pages of that story only to a buyer with a valid signed token. Free pages stay on GitHub Pages.
2. **Serverless backend** (Cloudflare Workers + KV/R2, Vercel or Netlify functions with a small database): stores purchases per account or per email link, checks them, and returns paid pages. Pages move out of `data/stories/` into private storage at publish time.
3. **Telegram Stars / app-store purchases**, if the stories later move into a Mini App or a native app: the same split applies, with the platform's payment confirmation checked server-side.

In every option the publish step would write only the free pages to the public site and send the paid pages to the private store.

## The workshop

Each story carries a **readiness** card: title, author, description, cover, pages with text and status, with the paywall position beside them. Each missing item is a link to the field that needs it. Separately, the dot meter beside every story in the rail shows one dot per page — filled where something is written, a hollow ring where the page is empty, hatched where it sits behind the paywall.

The workshop has its own theme and language, chosen from the globe button in its top bar and kept in that browser. On a phone the story list and the editor take turns, with «Все истории» to go back.

## Languages

The interface is in Russian, Ukrainian and English; the default comes from the browser and the reader can switch in the language and theme menu in the top bar (dark by default, light and sepia as options). Stories are in whatever language the admin writes them; each story has a language and the catalog can filter by it.

## Licences and credits

- Fixture stories and illustrations in `tests/fixtures/` are original, made for this project's tests.
- Fonts: Literata (TypeTogether for Google) and Onest, both under the SIL Open Font License 1.1.
