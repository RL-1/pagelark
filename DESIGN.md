---
name: Pagelark
description: v9. A reading app on the web with the calm of a modern product site — a warm white ground, ink text, Inter light for big titles, black pill buttons, pale grey trays with a white active segment, dotted list rules, and colour only where a story brings it (grainy orbs tinted by the story's spot). Literata for story text alone. One continuous strip of pages that turns across chapters. A bookmark-lark mark and a gold coin with the lark on it.
colors:
  bg: "#fdfcfc"
  bg-2: "#f5f3f1"
  bg-3: "#ebe8e4"
  cell: "#ffffff"
  label: "#0c0a09"
  label-2: "#6f6a64"
  label-3: "#a39e97"
  sep: "rgba(12, 10, 9, 0.09)"
  dots: "rgba(12, 10, 9, 0.22)"
  tray: "#f2f0ed"
  tray-on: "#ffffff"
  primary: "#0c0a09"
  primary-ink: "#ffffff"
  test: "#ff6a2b"
  danger: "#c4231a"
  coin-gold: "#f4b63f"
  coin-rim: "#c9821a"
  coin-mark: "#b06a0c"
  dark-bg: "#0b0a09"
  dark-bg-2: "#171614"
  rd-bg: "#fdfcfc"
  rd-ink: "#1c1917"
fonts:
  interface: "Inter 300–700, self-hosted (OFL)"
  story: "Literata (OFL)"
---

# Design System: Pagelark

## Overview

v9 replaces v8 («an iPhone app on the web»). The owner asked for the craft of the ElevenLabs website — «там красиво очень», including how it sells plans and credits — and for pages that turn on without stopping, chapter after chapter. A later round added a real logo, a coin, a coin economy, the workshop in the same style, and title-page details taken from Remanga. Both references give patterns and craft only: no logo, orb art, font (Waldenburg), copy or layout is copied from either.

Modes: **Operate** for the shell, search, library, profile, wallet and the workshop; **Persuade** for the plans page and the home hero; **Read** inside the reader, where the interface recedes and Literata carries the text.

## Brand

- **The mark** is a bookmark ribbon whose top is a crested lark: crest, round head, a beak to the right, the eye cut out (`fill-rule: evenodd`, so it works on any ground), the ribbon's V-notch as the tail. A page marker and a bird in one silhouette, legible at 14px. It lives in `assets/app.svg#mark` and `assets/icons.svg#mark`, drawn in `currentColor`.
- **The wordmark** is «Pagelark» in Inter 600 with tight tracking (−0.035em) beside the mark.
- **App icon** (`assets/app-icon.svg`, PNG 180/192/512): the white mark on ink, lit by a warm orange orb from the top left and a blue one from the bottom right. **Favicon**: the white mark on an ink rounded square.
- **The coin** (`#coin`) is drawn in its own fixed gold, the same on every ground: a rim, a face, an inner ring, the lark stamped in dark gold, and a small highlight. It never takes `currentColor`.

## Colour

- **Grounds.** Warm white `#fdfcfc`, white cells with a hairline ring shadow, `#f5f3f1` for trays, fields and pressed states. Dark (an option): `#0b0a09` / `#171614`.
- **Text.** Ink `#0c0a09`, secondary `#6f6a64`, tertiary `#a39e97`.
- **No brand accent.** The primary action is a black pill (white in dark). Colour comes from stories: each story's `spot` tints grainy SVG-noise orbs (via `oklch(from …)` relative colours) on its slide, its header and its paywall page.
- **Orange `#ff6a2b` has one job: test mode** — the dot in «Тестовый режим», the promo strip, the test tag on every price. In the workshop the same orange marks the paid part (lock, hatched dots).
- **Gold belongs to the coin alone.**

## Typography

- **Inter** for every word of the interface: 300 with tight tracking (−0.035 to −0.045em) for big titles (32px phone, 56px desktop story title), 400–600 for UI. Tabular numbers for prices, balances, counts.
- **Literata** for story text only: 18px default (15–26), 1.68 leading, hyphenated, about 35em measure.

## Shell

- **Phone.** A floating pill tab bar at the bottom (four tabs). A promo strip at the top of home and plans: «Тестовый режим: деньги не списываются» with a link to plans.
- **Desktop (≥1024).** A top bar: the wordmark, the tabs as text links with a grey pill for the current one, «Тарифы», the coin balance pill and a black plan pill. The content column carries hairline rules at its edges.

## Screens

- **Home.** A two-column hero (a light 64px headline; on the right a line about Pagelark and two pills), a carousel of story slides — each a grainy orb stage in the story's colours with the cover on it and a «Читать» pill with a play dot — genre chips with coloured dots, shelves, and a dark plans band at the end.
- **Story (title page, Remanga's pattern).** An eyebrow «Тип · Жанр · Год» (type and genre link to the catalog), the title, status and language pills, a stat row. On desktop the cover sits on the left with «Читать» and «Купить N» under it and stays in view while the page scrolls (sticky); the title, the tabs, the description and the chapters run on the right. «Главы» has a bar with the count and an order toggle (from the first chapter / newest first); the paid part keeps its header on top in either order. «Подробности» is a key/value table: the key in grey, the value in ink, dotted rules.
- **Reader.** One strip of leaves: every page the reader may open, chapter after chapter, with a chapter opener leaf where a new chapter starts and the paywall as a leaf where access ends. The strip follows the finger (resistance at the ends, flick or 18% of a page to turn), and also turns by tap zones, trackpad, arrows, Space and PageUp/PageDown. On desktop the page sits on a desk with its neighbours peeking. After a purchase the strip rebuilds and animates forward onto the opened page.
- **Paywall leaf.** The price large with the coin, the balance, what is missing, buy buttons, a line on what a plan would give, the test note.
- **Plans.** A light headline, a monthly/yearly tray («2 мес. в подарок»), the four plans as columns (the popular one dark with orbs), «everything in X, plus», coin packs, then «Как устроены монеты» and an FAQ.
- **«Как устроены монеты».** The coin economy as a bar ladder: what one coin costs at each step, packs in grey and plans in ink, each with its cents and its saving against the smallest pack. All values are labelled; the bars only show the steps going down. Then four rules: what coins buy, where they come from, that they never expire, and that this is a test.
- **Checkout, top-up.** Sheets on phones, centred cards on desktop: what you get, the price, and the test note under the button.

## Components

- Buttons: black pill (primary), white pill with a ring (secondary), text links. One primary per view.
- Trays: a pale grey track with a white active segment and a ring (tabs, billing, segmented controls), in the reader and the workshop alike.
- Lists: white groups with a ring, rows parted by dotted rules.
- Cards: a cover, one badge, a title of up to two lines, one meta line. No ratings, reader counts or invented numbers.
- Touch targets ≥ 44px; every icon-only control has a label.

## Depth and motion

Depth is a hairline ring plus a soft drop; covers carry `--shadow-cover`. Grain (SVG noise) sits on orbs only. Motion uses `cubic-bezier(0.22, 1, 0.36, 1)`; reduced motion turns it off.

## The workshop (admin)

The same system at working volume (`css/base.css` + `css/admin.css`, sprite `assets/icons.svg`). Light by default, dark and sepia as options in its own menu. Inter throughout, a light 32px story title, grey-tray fields that turn white with a ring on focus, black pills for «Публикация» and the first story, tray tabs (Описание / Страницы, Черновик / На сайте) with a white active segment. The readiness card, the chapter rail, the page meter (filled = text, ring = empty, hatched = paid) and the writing page on the reader's paper are unchanged in behaviour. The publish screen is plain about the token and what will appear.

## Do and don't

- **Do** label every price and buy button as test mode.
- **Do** keep the coin ladder honest: no step may be a worse deal than the one before it (a test enforces it).
- **Don't** add a brand accent colour, gradient buttons, or a border around a card.
- **Don't** set interface text in Literata or story text in Inter.
- **Don't** link to the workshop from the reader.
- **Don't** copy any real product's name, logo, art, fonts, colours or copy.
