---
name: Pagelark
description: A native-feeling iPhone reading app on the web — iOS dark as the showcase (#000 ground, #1c1c1e cells), iOS light, sepia only inside the reader; the system sans for every word of the interface and Literata for the story text alone; one tint, Ember, for progress, prices, the coin and the active tab; label-coloured pills for the primary action; the covers are the colour, and a story's cover lends its light to its own header and to its paywall sheet.
colors:
  bg: "#000000"
  bg-2: "#1c1c1e"
  bg-3: "#2c2c2e"
  cell: "#1c1c1e"
  cell-press: "#2c2c2e"
  fill: "rgba(118, 118, 128, 0.24)"
  fill-2: "rgba(118, 118, 128, 0.16)"
  label: "#ffffff"
  label-2: "rgba(235, 235, 245, 0.64)"
  label-3: "rgba(235, 235, 245, 0.34)"
  sep: "rgba(84, 84, 88, 0.6)"
  material: "rgba(24, 24, 26, 0.78)"
  sheet: "#1c1c1e"
  sheet-cell: "#2c2c2e"
  side: "#0c0c0d"
  seg-on: "#636366"
  tint: "#ff8a47"
  tint-deep: "#f26a1b"
  tint-ink: "#1a0b02"
  tint-soft: "rgba(255, 138, 71, 0.16)"
  tint-on-dark-chip: "#ffb184"
  primary: "#ffffff"
  primary-ink: "#000000"
  danger: "#ff6961"
  rd-bg: "#000000"
  rd-ink: "rgba(255, 255, 255, 0.88)"
  rd-muted: "rgba(235, 235, 245, 0.6)"
  light-bg: "#ffffff"
  light-bg-2: "#f2f2f7"
  light-bg-3: "#e5e5ea"
  light-cell: "#ffffff"
  light-label: "#000000"
  light-label-2: "rgba(60, 60, 67, 0.8)"
  light-sep: "rgba(60, 60, 67, 0.22)"
  light-material: "rgba(250, 250, 252, 0.84)"
  light-side: "#f7f7f9"
  light-tint: "#c2410c"
  light-tint-ink: "#ffffff"
  light-primary: "#000000"
  light-primary-ink: "#ffffff"
  light-danger: "#d70015"
  light-rd-ink: "#1c1c1e"
  sepia-rd-bg: "#f4ecdb"
  sepia-rd-ink: "#3a2e22"
  sepia-rd-muted: "rgba(80, 60, 40, 0.74)"
  spot: "per story (its accent, default #c4583a)"
typography:
  large-title:
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', Onest, sans-serif"
    fontSize: "34px / 41px (40px / 46px from 1024px)"
    fontWeight: 700
    letterSpacing: "-0.02em"
  nav-title:
    fontFamily: "system sans"
    fontSize: "17px"
    fontWeight: 600
  section-title:
    fontFamily: "system sans"
    fontSize: "22px / 28px"
    fontWeight: 700
    letterSpacing: "-0.012em"
  story-title:
    fontFamily: "system sans"
    fontSize: "24px / 29px (36px / 42px from 1024px)"
    fontWeight: 700
  slide-title:
    fontFamily: "system sans"
    fontSize: "26px / 30px (28px / 32px from 1024px), two lines at most"
    fontWeight: 700
  body:
    fontFamily: "system sans"
    fontSize: "17px / 22px"
    fontWeight: 400
  callout:
    fontFamily: "system sans"
    fontSize: "15px / 20px"
    fontWeight: 400
  footnote:
    fontFamily: "system sans"
    fontSize: "13px / 18px"
    fontWeight: 400
  group-header:
    fontFamily: "system sans"
    fontSize: "13px, uppercase, +0.02em"
    fontWeight: 600
  card-title:
    fontFamily: "system sans"
    fontSize: "14px / 18px, two lines at most"
    fontWeight: 600
  card-meta:
    fontFamily: "system sans"
    fontSize: "12px / 16px, one line"
    fontWeight: 400
  badge:
    fontFamily: "system sans"
    fontSize: "10.5px (9.5px on covers narrower than 118px)"
    fontWeight: 700
  tab-label:
    fontFamily: "system sans"
    fontSize: "10.5px"
    fontWeight: 600
  price-hero:
    fontFamily: "system sans"
    fontSize: "52px (paywall) · 64px (balance)"
    fontWeight: 700
    letterSpacing: "-0.03em"
    fontFeature: "tabular-nums"
  chapter-numeral:
    fontFamily: "system sans"
    fontSize: "96px, in the tint"
    fontWeight: 700
  reading:
    fontFamily: "Literata, 'Iowan Old Style', Georgia, serif"
    fontSize: "var(--read-size): 15-26px, default 18px"
    lineHeight: 1.68
    fontWeight: 400
rounded:
  badge: "6px"
  cover: "8px"
  segment: "9px (track) / 7px (thumb)"
  group: "12px"
  card: "16px (continue cards, balance card, filter cards) / 20px (carousel slide)"
  sheet: "22px (top corners on phones, all corners as a desktop card)"
  pill: "999px"
spacing:
  pad: "16px (<390) · 20px (390+) · 32px (1024+)"
  nav-height: "44px"
  tab-height: "50px + safe area"
  row-gap: "28-36px between sections"
  card-gap: "12px in swipe rows, 12-28px in grids"
components:
  tab-bar: "Fixed bottom material bar, four tabs (Главная, Поиск, Библиотека, Профиль), outline icon off / filled icon in the tint when current, 10px labels; hidden on pushed screens (story, reader, wallet). From 1024px it is a 248px left sidebar with the brand, rows and a balance card."
  nav-bar: "44px; a back chevron in a 36px round button on pushed screens; the title fades in, centred, once the large title or the story header has scrolled under it; material background only when stuck."
  large-title: "34px bold title at the top of each tab screen (the home screen carries the mark and a coin pill)."
  button-primary: "50px pill in the label colour (white on dark, black on light) with the inverse ink; one per screen."
  button-secondary: "50px pill on the system fill."
  button-round: "50px circle (back on the paywall)."
  chip: "34px pill on the fill; pressed = label colour with inverse ink; a count in label-2."
  segmented: "iOS segmented control: 2px track on fill, 7px thumb in seg-on."
  group: "Inset grouped list: 12px radius, cells 44px+ with an optional 32px round icon tile, value in label-2, chevron; hairline separators that start after the icon."
  cover-card: "Cover 2:3 with an 8px radius and a 0.5px edge, a badge top left (Бесплатно / Бесплатно N гл. / Бесплатно N стр. on white, lock + price on dark glass, Куплено in the tint), a 3px progress bar at the bottom; title two lines, one meta line (genre · language when different · lock + price)."
  slide: "Home carousel: 4:5 cover slide with a scrim tinted by the story colour, title, one meta line, a white «Читать» pill and a glass price tag; scroll snap and page dots. From 1024px a 16:10 slide with the cover inset on its own blurred light."
  continue-card: "300px card: cover thumb, title, where you are, a tint progress bar, a round play button in the label colour."
  sheet: "<dialog> bottom sheet: grip, centred title, round close, dimmed backdrop, drag or flick down to close, Esc, focus kept inside and returned to the opener; a desktop card centred from 1024px."
  paywall: "The page under the lock is the story's cover on its own blurred light with a tint lock badge; a docked sheet glows with the story colour and carries the title, what opens, the price in big numerals with the coin, the balance (and what is missing), back + «Купить (тест)», the whole-story option for chapters and the test-payment note."
  reader-bars: "Top: back, title + chapter or page, Aa. Bottom: prev, a progress track (read in the tint, the paid part hatched), «Страница N из M», next. Both hide on a tap in the middle."
---

# Design System: Pagelark

## Overview

v8 replaces the v7 «Ink, light and dots» reader outright. The owner's verdict on v5–v7 was that the reader looked like a website — the fonts, the cards, the header, the blocks — and they chose «как приложение»: a bottom tab bar, a carousel of big covers, bottom sheets and a dense, neat interface, with three dark premium iOS screens as references (a glowing bottom panel beside a round button, an «Add funds» screen with a big centred amount over a grouped radio list and one pinned CTA, and a black screen with one softly lit card, a stat trio and a white CTA). The density benchmark is the serial-fiction apps (Remanga, GoodNovel, Galatea).

So the reader is built as an iPhone app that happens to run in the browser, and it borrows the platform's grammar on purpose, because the reader already knows it: large titles that collapse into a centred nav title, inset grouped lists, segmented controls, chips, a material tab bar, sheets with a grip. Brand lives in a few precise places rather than in a costume: the Ember tint, the covers, and the one signature — **a story's cover lends its light to its own header and to its paywall sheet**.

Surface mode: **Operate** for the shell, the catalog, the library, the profile and the wallet (scanability and native expectations first); **Read** for the reader (the interface recedes, Literata carries the text).

The concept roll that new work normally starts with was skipped: the owner pinned the direction and the references, and the brief wins.

## Colour

- **Grounds.** Dark: `#000` ground, `#1c1c1e` cells and sheets, `#2c2c2e` raised and pressed. Light: white ground on plain screens, `#f2f2f7` grouped ground on Library, Profile and Wallet (with white cells), exactly as iOS does. The status-bar `theme-color` follows the screen's own ground.
- **Labels.** iOS label ramps: `label`, `label-2` (64% / 80%), `label-3`, hairline `sep`. No borders around cards; separation is tone, space and the 0.5px hairline inside a group.
- **One tint: Ember** (`#ff8a47` on dark, `#c2410c` on light; 9.4:1 on black, 5.2:1 on white). It marks progress (bars, the read part of the track), money (the coin, prices, «Не хватает»), the active tab and sidebar icon, «Все ›» links, the chapter numeral and focus. Why Ember: reading apps tint warm (Books, Audible) and a warm accent sits beside illustrated covers without fighting them, where the blue system tint reads as a settings screen. It replaces v7's split (Lumen indigo for light, Ember for money) — one tint is easier to read and closer to the references.
- **The primary action is a pill in the label colour** (white on dark, black on light), as in reference 6. A tinted button would compete with the covers; the label colour never does.
- **The covers are the colour.** Each story's `spot` (its accent) tints the carousel scrim, the blurred story header, the paywall scene and the paywall sheet's glow. Nothing else on the page carries a hue.
- **Sepia** exists only inside the reader (`rd-bg #f4ecdb`, ink `#3a2e22`); outside the reader a sepia choice renders as light.

## Typography

- **The system sans sets every word of the interface** (SF Pro on Apple devices), with Onest as the fallback that ships with the site, then Segoe/Roboto. The iOS type ramp: 34 large title, 22 section, 17 body, 15 callout, 13 footnote and group headers (uppercase), 12 meta, 10.5 tab labels.
- **Literata sets the story text and nothing else** — the reading page at 15–26px (default 18) and 1.68 line height, measure 35em, hyphenated. It never appears in titles, buttons or cards.
- **Numbers are tabular** wherever they count: prices, balances, page counts, the folio, tab counts.
- Big numerals (52px paywall price, 64px balance, 96px chapter numeral) are the only display type; there is no decorative headline type.

## Icons

One inline SVG stroke set, `assets/app.svg`: a 24px grid, 1.8 stroke, round caps and joins, `currentColor`. Tab icons come in outline and filled pairs (off / current). The coin is drawn, not lettered: a filled disc, an inner ring and a small four-point sparkle. No emoji, no Unicode glyphs as icons. The admin keeps its own sprite, `assets/icons.svg`.

## Shell and navigation

- **Phones.** No website header or footer. A fixed four-tab bar (Главная, Поиск, Библиотека, Профиль) on a blurred material with safe-area padding. Tab screens open with a large title; scrolling it under the 44px nav bar fades in the small centred title and gives the bar its material. Pushed screens (story, reader, wallet) hide the tab bar and show a back chevron in a round button; the story page's nav floats over the cover light until it is stuck.
- **Transitions.** Hash routes keep a history index, so moving deeper slides in from the right, going back slides out, and switching tabs cross-fades — via the View Transitions API where it exists (the tab bar keeps its own transition name, so it never moves). Reduced motion turns all of it off. Scroll position is remembered per entry, and focus moves to the screen's title.
- **Deep links** keep working: `#/s/<slug>`, `#/r/<slug>/<page>`, `#/catalog?…`, `#/library?tab=…`, `#/shelf/<id>`, `#/profile`, `#/wallet` (the old `#/library?tab=wallet` redirects there).
- **Desktop (≥1024px).** The tab bar becomes a 248px left sidebar: the mark, the four destinations as rows, and the balance card with «Пополнить (тест)» at the bottom. Content sits in a centred column up to 1120px; grids grow to as many 150px columns as fit; the carousel shows a 16:10 slide with the cover inset on its own blurred light; the story header becomes two columns (cover, then title, tags, stats and the actions inline instead of a bottom bar); sheets become centred cards. A sidebar rather than a top tab bar because it is what the same app looks like on iPad and Mac (Books, Music, App Store), it keeps the four destinations and the balance always one click away, and it leaves the full height for covers. The reader alone runs full-bleed, without the sidebar.
- **PWA.** `viewport-fit=cover`, `theme-color`, `apple-mobile-web-app-capable`, a translucent status bar, `manifest.webmanifest` with 192/512 (and maskable) icons, a 180px touch icon.

## Screens

- **Главная.** The mark and a coin pill; a swipeable carousel of big covers (up to six featured stories, padded from the shelf) with snap and page dots; «Продолжить чтение» as compact cards with a progress bar and a play button; genre chips with counts; then swipe rows — the first collection (larger covers, with its note), Популярное, Новинки, other collections, Обновлённые, a row per genre that has three stories — each with «Все ›». A story never appears in two rows in a row nor more than twice on the page; a row left with fewer than two stories is dropped. With one to three stories the page becomes the carousel, a «На полке» grouped list and «Как это устроено»; with none it is an onboarding screen (a fan of three cards, «Полка пока пустая», and how Pagelark works).
- **Поиск.** A search field with a clear button, a chip scroller (Фильтры with a count, genre quick chips, «Бесплатно», «Завершено»), a result count with the sort menu, and a 3-column cover grid on phones. The filter sheet holds every facet (genre, status, type, language, free pages, sort) and a «Показать N» button that counts live.
- **История.** The cover on its own blurred light; title, type / status / genre / language tags; a stat row (chapters or pages · free · price); a segmented control «Описание / Главы» (or «Страницы»); the description with «Ещё», tags, a grouped «Подробности» list and «Похожие истории». Chapters and pages are inset grouped rows: a number tile, title and length, a check for read, «Читаете» for the current one, lock and price for the locked ones, and one card before the first locked row that names the paid part and the whole-story price. A sticky bottom action bar holds «Купить N» and «Читать» / «Продолжить · Стр. N из M», with the test-mode note under it.
- **Читалка.** Distraction-free: Literata on the reader's own paper; a tap in the middle hides and shows the bars; left and right thirds, swipes and arrow keys turn the page. Top bar: back, the title and the chapter or page, Aa. Bottom bar: prev, the progress track (read in the tint, the paid part hatched), «Страница N из M», next. The Aa sheet holds three paper swatches (light, sepia, dark) and a size stepper. A new chapter opens on a card with its numeral in the tint.
- **Paywall.** A bottom sheet docked over the story's cover light: the title, what will open, the price in big numerals with the coin, the balance (and how much is missing), a round back button and «Купить (тест)» / «Открыть главу (тест)», «Купить всю историю (тест)» for serials (with «Целиком дешевле…» when it is), and the test-payment note. Buying with too few coins opens the test top-up sheet; a successful purchase animates the lock open.
- **Библиотека.** A segmented control (Читаю / Прочитано / Куплено, with counts) over grouped rows with cover thumbnails, where you are and a progress bar; the test purchases can be reset under «Куплено».
- **Профиль.** The balance card (like reference 6: one lit card, a big number, the test-mode dot, a white «Пополнить (тест)»), rows to the wallet and the library, settings rows for the language, the theme and reading, «О Pagelark» and the test-mode resets.
- **Кошелёк.** Like reference 5: the balance big and centred, «Тестовое пополнение» as a grouped radio list with round coin tiles and «На счету станет N», the history as grouped rows, and one pinned CTA, «Пополнить на N».

## Components

See the `components` block above for the measurements. Rules that hold across them:

- One primary pill per screen. Secondary actions are fill pills, chips, or tint links.
- Cards are a clean cover with one badge, a title of at most two lines and one meta line. No ratings, no reader counts, no invented numbers: the only figures are the reader's own and what the admin set.
- Sheets always have a grip, a centred title and a round close; they close by drag, flick, backdrop tap, the close button or Esc, keep focus inside and return it to the opener.
- Touch targets are at least 44px; every icon-only button has a label.

## Depth and motion

- Depth is tone first (ground → cell → raised), then material blur for the bars and sheets, then a cover shadow (`0 1px 2px, 0 10px 24px -10px`) and a 0.5px cover edge.
- Glow is reserved for the signature: the blurred cover behind the story header and the paywall, the story-colour wash at the top of the paywall sheet and the top-up sheet. Nothing else glows.
- Motion: `cubic-bezier(0.22, 1, 0.36, 1)`; push and pop are a short slide-and-fade of about 0.32s (42px in, 28px out), tabs cross-fade in about 0.2s, sheets slide up and down, the paywall lock opens in about 0.56s, press feedback scales to 0.97. All of it is off under `prefers-reduced-motion`.

## Do and don't

- **Do** let the platform pattern do the work when the reader already knows it.
- **Do** keep every payment label honest: «(тест)» on every buy and top-up button, the test-mode note beside every price.
- **Don't** add a second accent, a gradient button, or a border around a card.
- **Don't** set interface text in Literata, or story text in the sans.
- **Don't** put a website header, footer or hero on a phone screen.
- **Don't** link to the admin from any reader screen.
- **Don't** copy any real catalog's name, logo, colours, illustrations or copy.

## The workshop (admin) — unchanged

The admin was not redesigned in v8. It still loads `css/base.css` + `css/admin.css`, the `assets/icons.svg` sprite and `js/ui.js`, so it keeps the v7 «Ink, light and dots» tokens (ink ground, Lumen, Ember for money, the dot gauge). Those tokens are documented in the v7 DESIGN.md (commit a670682). Its preview phone loads the new reader (`index.html?preview=1`), so the preview shows what readers will see.

The workshop is the same world as the reader, at lower volume. It is an **Operate** surface: density, plain labels and familiar controls come before expression, and the craft shows in the details.

- **Ground and tone.** Ink `bg`, cards and fields one tone above it, no borders; `surface-2` for the selected row. It carries no palette of its own — every colour comes from `base.css`, so the theme chosen in the workshop's own top bar (dark, light or sepia) dresses the whole tool, and the preview phone with it.
- **Controls.** 46px fields on `surface` with a 1px inset line and a 2px `focus` ring; selects are pills with the house chevron instead of the platform arrow; a number carries its unit inside the field on the right (the currency glyph in Ember for a price, «страниц» for the free count); a switch replaces the default checkbox; the accent is a row of round swatches plus a colour well. Buttons are the house pills — solid for Publish and for the first story, outlined for everything else, ghost for the top bar. A story's state in the rail is quiet: «На сайте» is a `surface-3` pill with a dot (the usual state), «Черновик» an outline (the exception); the solid pill belongs to Publish alone.
- **Readiness, not a nag.** Every story shows one card: six checks (title, author, description, cover, pages with text, status) as a dot row and a count, each missing one a link that jumps to the field that needs it, then three facts — how the story is divided into chapters, whether it is finished, and where the paid part starts. Nothing here blocks publishing; `validateStory` still owns what does, and that appears as one `danger`-tinted band above the tabs.
- **Chapters.** The rail grew a layer: a chapter row (number in a ring, title, pages, free or paid) with the open chapter's pages nested under it, and the chapter's own settings — title, free/paid switch, price — in a `surface` card above the page editor. A story with no chapters shows one row, «Все страницы», and the button that divides it. A number field never rebuilds the editor on blur, so the click that leaves it is never swallowed.
- **Collections.** Their own view, reached from the top bar: one `surface` card per collection with its name, its line, and its stories as rows that move and leave by the same arrow and trash buttons as pages.
- **The page meter.** The dot gauge counts pages in the workshop too, with one more state: a filled dot is a page with text, a **hollow ring is a page with nothing on it**, and hatched is behind the paywall (an empty paid page is an Ember ring). It runs in the story rail, in the publish list, and the same empty-page count appears under the page list and as a warning before publishing — which never blocks it.
- **Writing.** The page editor writes on the reader's own paper (`page` / `page-ink`) in Literata at the reader's measure (36em), with pill formatting controls above and the word count on the right. The picture slot is a drop zone that also takes a dropped file on the cover. Pages reorder by drag or by the arrow buttons, and the paid boundary shows in the page list as the one **vault** strip — the same meaning it carries on the reader.
- **Publishing** says plainly what will appear: each published story as a row with its cover, page count and free/paid gauge, then the diff, then the steps. After the commit lands, the card gives the wait («за минуту-две»), the site link and a link straight to each story.
- **At 390.** The rail and the editor are one pane at a time, with «Все истории» to go back; the top bar keeps the mark, three icon buttons and the Publish pill. Nothing overflows at 360.
- **Empty states.** No stories at all: the dot field and the drawn shelf, a line about what the workshop is for, and one solid pill. The rail says the same thing in one sentence.
