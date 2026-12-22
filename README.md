# Pagelark

Illustrated stories read page by page on a phone, published as chapters. The first chapters (or the first pages of a story with no chapters) are free; the rest open with coins, which come from a monthly reading plan or from packs. Payments and coins are **test-only** for now — no money moves, and nothing on the site pretends otherwise.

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
npm test             # unit tests: chapters and the migration from the flat shape, chapter
                     # locking, the wallet and unlocks, progress, catalog (status,
                     # collections, similar stories), page format, site build, publish
                     # diff/commit against the mock, i18n, backups
npm run e2e          # real browser: tab bar, carousel, catalog chips and the filter sheet,
                     # read free pages, hit the paywall, top up, unlock a chapter, buy a
                     # story whole, the wallet, profile and library tabs, reading settings,
                     # languages, theme, 360 and desktop; one-story site: the single slide
                     # and the drawn placeholder cover;
                     # admin: create a story, split a flat story into chapters, rename,
                     # reorder and price them, move a page, curate collections, publish
npm run screens      # screenshots (390 dark, 390 light, sepia, 360, 1280; the full library,
                     # two and three stories, one story and an empty site; every screen
                     # and every sheet) into
                     # ~/Downloads/claude-2026-12-20/pagelark-v8 (or a given folder)
```

The browser tests use `playwright-core` with an already installed Chromium. If none is found, set `PLAYWRIGHT_CHROMIUM=/path/to/chrome` or run `npx playwright install chromium`.

## What is where

```
index.html            reader app (tabs: home, search, library, profile; story page, reader, paywall, wallet)
admin/index.html      the workshop (admin)
css/                  app.css (the reader app), base.css + admin.css (the admin)
js/core/              shared logic without DOM: chapters, paywall, wallet, progress, payments,
                      catalog, page text format, site build, publish (GitHub Git Data API),
                      zip, i18n
js/reader/app.js      reader UI; js/reader/sheet.js: bottom sheets
assets/app.svg        the reader's icon sprite (the admin keeps assets/icons.svg); Lucide icons
manifest.webmanifest  install metadata and icons (assets/app-icon-*)
js/admin/             admin UI, IndexedDB storage, image compression
data/catalog.json     published catalog (written by the admin)
data/stories/*.json   one file per published story
media/                images written by publishing (uploads become WebP); absent until then
fonts/                Manrope (interface), Literata (story text), Onest (declared, unused);
                      self-hosted, SIL Open Font License
dev/                  local server and mock GitHub API
tests/                unit tests and browser tests
tests/fixtures/       demo library for tests and screenshots (never shipped)
```

## Story format

A story is linear and serial: it holds **chapters**, and a chapter holds pages. A story written before chapters existed has a flat `pages` array instead, and is read as **one unnamed chapter holding those pages** — it looks and reads exactly as it did. Nothing in the reader, the workshop or the catalog has to know which shape a story is in: they all ask `chaptersOf(story)` (`js/core/chapters.js`).

Each page has text and an optional image.

Page text is plain text with a few marks:

- empty line: new paragraph
- a line starting with `— ` (or `- `): a line of dialogue
- `**bold**`, `*italic*`
- `* * *` on its own line: scene break

A story with no cover picture is not left blank: the reader and the admin draw one from the story's own colour, the house dot field and the title's initials.

Each story also has a **type** (Рассказ, Повесть or Роман, shown as a badge on its cover), a **«В Популярном»** checkbox that puts it on the home page's Popular shelf, and a first-publish date kept automatically; the New shelf sorts by it and the Updated shelf shows stories edited at least a day after that.

### What is free and what costs coins

- **A story with chapters:** each chapter is either free or locked at its own price. The workshop sets how many chapters are free (the first N) and what one locked chapter costs; a chapter can also be switched over by hand. The whole-story `price` is the bundle, and the workshop says plainly whether the bundle is the better deal.
- **A story with no chapters:** `freeUntil` is the number of free pages. `freeUntil: 4` means pages 1–4 are free and the paywall stands before page 5. A price of 0, or `freeUntil` equal to the page count, makes the story free. This is the rule the site had before chapters, kept unchanged.

Unlocking spends **coins** from the reader's wallet (browser-only, test mode). A whole-story purchase opens every chapter, including chapters published later. Purchases made before chapters existed still count: it is the same record.

### The coin economy

One coin is the only currency. Coins come two ways, and every step makes a coin cheaper than the one before it (`coinLadder()` in `js/core/plans.js`; `tests/plans.test.mjs` fails if a step stops being cheaper):

| Way | Coins | Price | ¢ per coin | vs. the smallest pack |
|---|---|---|---|---|
| Pack | 60 | $0.99 | 1.65 | base |
| Pack | 200 | $2.99 | 1.50 | −9% |
| Pack | 450 | $6.49 | 1.44 | −12% |
| Pack | 1000 | $12.99 | 1.30 | −21% |
| Plan «Читатель» | 250 a month | $2.99/mo (first month $0.99) | 1.20 | −27% |
| Plan «Запойный» | 650 a month | $6.99/mo | 1.08 | −34% |
| Plan «Коллекционер» | 1500 a month | $14.99/mo | 1.00 | −39% |

- A plan's coins arrive on the day it starts and then monthly (yearly plans too); a yearly plan costs ten months. While a plan is active every pack gets +10 / +20 / +30% on top.
- Moving up starts the new plan at once; moving down or cancelling waits for the end of the paid period. Coins never expire, and chapters once opened stay open.
- The plans page explains all of this under «Как устроены монеты», with the same ladder drawn as bars.
- Everything is test-only: the prices are what a real checkout would charge; nothing is charged.

Each story also carries a **status** — `ongoing` or `complete` (в процессе / завершено) — shown as a badge and filterable in the catalog.

### Data format (version 2)

`data/catalog.json`:

```jsonc
{
  "format": "pagelark-catalog",
  "version": 2,
  "site": { "title": "Pagelark" },
  "generatedAt": 1797700120061,
  "collections": [                      // curated in the workshop, shown as home-page rows
    { "id": "…", "title": "Читать ночью", "note": "Выбор редакции", "slugs": ["a", "b"] }
  ],
  "stories": [
    {
      "slug": "a", "title": "…", "author": "…", "lang": "ru", "genre": "drama",
      "type": "novella", "completion": "ongoing", "featured": false, "tags": [],
      "description": "…", "cover": "media/x.webp", "accent": "#2c6f7b",
      "price": 39, "currency": "coin",   // the whole-story bundle, in coins
      "createdAt": 0, "updatedAt": 0,
      "pageCount": 12, "freeUntil": 4,   // pages in all, free pages in all
      "chapterCount": 4, "freeChapters": 1, "chapterPrice": 9,
      "order": 1
    }
  ]
}
```

`data/stories/<slug>.json` carries the same fields (without the derived counts) plus the text. A story with chapters writes them:

```jsonc
{
  "slug": "a", "…": "…",
  "chapters": [
    { "id": "c1", "title": "Без номера", "free": true,  "price": 0, "pages": [{ "text": "…", "image": "", "alt": "" }] },
    { "id": "c2", "title": "Кондуктор",  "free": false, "price": 9, "pages": [] }
  ]
}
```

A story **without** chapters writes exactly the file it always wrote — `freeUntil` and a flat `pages` array, no `chapters` key — so publishing a story that was never divided changes nothing in it but the new `completion` field. Chapter `id`s are what a reader's unlocks are recorded against, so the workshop never reuses one.

A collection's name is content, like a story's title: it is written once, in whatever language the owner writes in, and is not translated.

## Publishing

The **Опубликовать** button:

1. builds the site files from the stories marked «На сайте»: `data/catalog.json`, `data/stories/<slug>.json` and every image they use;
2. reads the branch and its file tree from GitHub and compares by git blob hash, so only changed files are uploaded;
3. uploads the changed files as blobs, builds one tree (with deletions for stories that were unpublished or removed), creates **one commit** and moves the branch to it.

Before you publish, the workshop shows every story that will appear with its cover, chapter and page count and free/paid gauge, names the collections that will show on the home page, and warns about pages with nothing written on them — a warning, never a block. Only `data/` and `media/` are ever touched. The site code itself (HTML, CSS, JS) is pushed once with git, see below. If somebody else pushes to the branch in the middle of a publish, the branch update is refused and the admin asks you to check again; nothing is overwritten.

**Загрузить с сайта** reads the published catalog, stories, chapters, collections and images back into the admin. Use it to move work to another browser or computer (drafts are not on the site; move those with **Резервная копия**, a JSON or ZIP file of the whole library including drafts and images).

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
- **The paywall is not real protection.** On a static site the paid pages are ordinary JSON files anyone can download (`data/stories/<slug>.json`). The reader simply chooses not to show them until a (test) purchase or chapter unlock is recorded in the browser's localStorage, and clearing site data or opening the JSON directly gets around it. The coin balance lives in the same place and can be edited just as easily. That is fine for test payments, not for real money.

## Real payments later

Money can enter two ways: the reader buys a pack of coins, or takes a reading plan (`js/core/plans.js`). Coins then unlock a chapter or a whole story, and that part never touches the provider — it is the wallet spending what is in it. Both purchases go through one small provider interface (`js/core/payments.js`): a provider has `purchase({ sku, kind, title, coins, price, currency })` and returns `paid`, `cancelled` or `failed`. Today the only provider is the test one: it shows the checkout with the USD price a real one would charge, and charges nothing.

To take real money the paid pages must stop being public files, which means adding a small server, and the wallet balance must move to that server too — a balance kept in the browser is a balance the reader can edit. Options, from least to most work:

1. **Payment links + a tiny serverless function** (Stripe Payment Links, LemonSqueezy, Paddle): the function receives the payment webhook, and serves the paid pages of that story only to a buyer with a valid signed token. Free pages stay on GitHub Pages.
2. **Serverless backend** (Cloudflare Workers + KV/R2, Vercel or Netlify functions with a small database): stores purchases per account or per email link, checks them, and returns paid pages. Pages move out of `data/stories/` into private storage at publish time.
3. **Telegram Stars / app-store purchases**, if the stories later move into a Mini App or a native app: the same split applies, with the platform's payment confirmation checked server-side.

In every option the publish step would write only the free pages to the public site and send the paid pages to the private store.

## The workshop

Each story carries a **readiness** card: title, author, description, cover, pages with text and status, with three facts beside them — how the story is divided into chapters, whether it is finished, and where the paid part starts. Each missing item is a link to the field that needs it. Separately, the dot meter beside every story in the rail shows one dot per page — filled where something is written, a hollow ring where the page is empty, hatched where it sits behind the paywall.

**Chapters** live in the «Главы» tab: the rail lists them, the open one shows its pages, and the card above the page editor holds that chapter's title, its free/paid switch and its price. A story that has no chapters shows one row, «Все страницы», with its pages under it and a **«Разделить на главы»** button: pressing it turns the free pages into the first chapter and the paid ones into the second, so exactly the same pages stay locked and nobody loses a story they bought. A page moves between chapters with the «Перенести в главу» select under the editor.

**Подборки** (collections) are the rows on the home page: a name, an optional line under it, and the stories the owner picked, in the order they picked them. This is what the site shows instead of pretending to know what is popular.

The workshop has its own theme and language, chosen from the globe button in its top bar and kept in that browser. On a phone the story list and the editor take turns, with «Все истории» to go back.

## What the site does not claim

Those commercial serial platforms show ratings, view counts, "10K readers" and personalised recommendations. All of that needs a server and real users, which a static site does not have, so none of it is here and none of it is simulated. What the home page shows comes from three honest sources only: the collections and badges the owner set by hand, the dates in the data, and this reader's own progress and purchases. «Похожие истории» is plain overlap of genre and tags, with no claim of being a recommendation.

## Languages

The interface is in Russian, Ukrainian and English; the default comes from the browser and the reader can switch in the language and theme menu in the top bar (dark by default, light and sepia as options). Stories are in whatever language the admin writes them; each story has a language and the catalog can filter by it.

## Licences and credits

- Fixture stories and illustrations in `tests/fixtures/` are original, made for this project's tests.
- Fonts: Manrope (Mikhail Sharanda), Literata (TypeTogether for Google) and Onest, all under the SIL Open Font License 1.1.
- Icons: [Lucide](https://lucide.dev), ISC licence; the mark and the coin are Pagelark's own.
