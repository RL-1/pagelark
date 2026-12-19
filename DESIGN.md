---
name: Pagelark
description: A night shelf of short illustrated stories, in the layout readers know from manga and webtoon catalogs; Dawn coral for every action.
colors:
  bg: "#141114"
  bg-raise: "#1b171c"
  surface: "#221d23"
  surface-2: "#2d272f"
  text: "#f1eaed"
  muted: "#b3a7af"
  faint: "#8c8189"
  dawn: "#ff8a5c"
  dawn-hover: "#ff9d76"
  dawn-ink: "#1f0e07"
  dawn-text: "#ff9a70"
  free: "#8ad9ab"
  price: "#f0bf5f"
  scrim: "rgba(12, 9, 12, 0.82)"
  focus: "#8cc3f0"
  light-bg: "#f4f1f2"
  light-surface: "#ffffff"
  light-surface-2: "#ebe5e8"
  light-text: "#1b161b"
  light-muted: "#5f555c"
  light-dawn: "#ec6a3d"
  light-dawn-text: "#b4441b"
  light-free-text: "#1b7444"
  sepia-bg: "#efe6d6"
  sepia-surface: "#f9f3e7"
  sepia-text: "#2f2418"
  page-night: "#161316"
  page-night-ink: "#e6dedb"
  page-white: "#fbf9f7"
  page-white-ink: "#231c1f"
  page-sepia: "#f3e7cf"
  page-sepia-ink: "#3b2a1b"
typography:
  wordmark:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "20px"
    fontWeight: 600
    fontStyle: italic
  title:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "23px / 36px from 760px"
    fontWeight: 600
    lineHeight: 1.15
  section:
    fontFamily: "Onest, -apple-system, sans-serif"
    fontSize: "18px / 21px from 760px"
    fontWeight: 700
  card-title:
    fontFamily: "Onest, -apple-system, sans-serif"
    fontSize: "13.5px"
    fontWeight: 600
    lineHeight: 1.3
  ui:
    fontFamily: "Onest, -apple-system, sans-serif"
    fontSize: "14–15px"
    fontWeight: 400
  meta:
    fontFamily: "Onest, -apple-system, sans-serif"
    fontSize: "12–13px"
    fontWeight: 500
  badge:
    fontFamily: "Onest, -apple-system, sans-serif"
    fontSize: "10.5–11.5px"
    fontWeight: 600
  reading:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "16–24px, set by the reader (default 18px)"
    lineHeight: 1.62
rounded:
  badge: "5px"
  cover: "6px"
  chip: "8px"
  button: "10px"
  field: "10px"
  panel: "12px"
  sheet: "18px"
spacing:
  gutter: "16px"
  max-width: "1240px"
  strip-gap: "12px / 16px"
  grid-gap: "18px 10px / 26px 16px"
components:
  button-accent:
    backgroundColor: "{colors.dawn}"
    textColor: "{colors.dawn-ink}"
    rounded: "{rounded.button}"
    height: "46px"
  button-quiet:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.text}"
    rounded: "{rounded.button}"
    height: "46px"
  chip-selected:
    backgroundColor: "{colors.dawn}"
    textColor: "{colors.dawn-ink}"
    rounded: "{rounded.chip}"
    height: "34px"
  type-badge:
    backgroundColor: "{colors.dawn}"
    textColor: "{colors.dawn-ink}"
    rounded: "{rounded.badge}"
  free-chip:
    backgroundColor: "{colors.scrim}"
    textColor: "#f3edf0"
    rounded: "{rounded.badge}"
---

# Design System: Pagelark

## Overview

**North star: "The night shelf."** The owner asked for the layout readers know from manga and webtoon catalog sites (they named remanga.org as the reference). Pagelark takes the genre's patterns, not its look: a dark, dense, cover-led catalog with horizontal shelves, vertical cover cards with badges, a filter panel beside a grid, and a title page with a blurred cover backdrop. Nothing is copied: not the name, logo, colours, illustrations or copy.

Pagelark's own identity sits in three places:
- **Dawn**, a warm coral (`#ff8a5c`). A lark sings before sunrise, so the one accent is the colour of first light. It marks every action (Read, Buy, selected chip, the type badge, the active tab, the progress line) and nothing decorative.
- **Literata** for the wordmark (italic), story titles on the title page, the empty-shelf headline and the reading page. Everything else is Onest, so the catalog stays dense and quiet and the stories read like books.
- **The lark mark**: a page with a folded corner and a bird. It appears in the top bar, the footer, the first page of every story, the end card and the empty shelf.

Each story keeps its own spot colour (`--spot`, set by the admin). It only colours that story's drop cap and scene breaks in the reader and the cover placeholder when a story has no cover.

## Colours

Dark is the default for everyone (no `prefers-color-scheme` guessing); light and sepia are a choice in the language and theme menu or in the reader settings. All three themes share the structure below; only the values change.

- **Ground**: `bg` for the page, `bg-raise` for the top bar, popovers and sheets, `surface` and `surface-2` for fields, chips and quiet buttons. Rank comes from these tone steps and hairlines (`--line`, `--line-2`), not from borders around cards.
- **Text**: `text`, `muted` for secondary text (at least 4.5:1 on `bg` in every theme), `faint` only for locked rows and decorative icons.
- **Dawn**: the action colour. Buttons and selected chips use Dawn with `dawn-ink` text (dark text on coral reads at 7:1). Text links in Dawn use `dawn-text`, a lighter (dark theme) or deeper (light theme) variant that passes 4.5:1.
- **Free** (mint): the dot on the free-pages chip and the "N pages free" line. Text uses `free-text`, which is deeper in light themes.
- **Price** (gold): the star and coin icons and the test-mode dot.
- **Scrim**: the near-black pill behind chips laid over cover art, the same in every theme, so chips stay legible on any cover.
- **Reading page**: night, white or sepia paper with its own ink, picked in the reader settings.

## Typography

- Wordmark: Literata italic 600, 20px.
- Title page title: Literata 600, 23px on phones, 36px from 760px, balanced.
- Section headings (shelves, catalog, library): Onest 700, 18–24px.
- Card titles: Onest 600, 13.5px, two lines at most.
- Meta and labels: Onest 500, 12–13px, sentence case, no letter spacing.
- Badges and chips on covers: Onest 600, 10.5–11.5px.
- Reading: Literata 400 at the reader's size (`--read-size`, 16–24px), line height 1.62, 34em measure, indented paragraphs, hyphenation, a drop cap on page one.

**The Reader Owns the Size Rule.** Reading text size comes only from the reader's setting. Nothing on the page may fix it.

## Layout

- Container 1240px with 16px gutters plus safe areas.
- **Top bar** (sticky, blurred `bg-raise`): mark and wordmark, Catalog, search, «Мои покупки», language button. Below 760px the links become 44px icon buttons and search becomes an icon that opens the catalog with its search field focused.
- **Home**: horizontal shelves, in this order and only when they have stories: Continue reading (from local progress), Popular (stories the admin marked), New (by first publish date), Updated (edited at least a day after first publish), then one shelf per genre with two or more stories. Shelves scroll with snap; arrow buttons appear on wide screens with a pointer. Popular cards are larger. No invented numbers anywhere.
- **Catalog**: three columns on phones, four from 600px, an auto-fill grid next to a 290px sticky filter panel from 900px. On phones the filters fold into a «Фильтры» disclosure with a count of active filters. Sort is a select beside the heading.
- **Title page**: a blurred, faded copy of the cover behind the header; the cover (118px on phones, 220px wide), badges, title, page count and free pages; Read/Continue and Buy; then tabs «Описание» (description clamped to four lines with «Подробнее», tags, facts) and «Страницы» (one row per page, a paid-part gate with lock and price, locked rows that are not links).
- **Reader**: fixed full-screen page between a top bar and a bottom bar with the progress track; the locked part of the track is hatched with a small lock at the boundary.

## Components

- **Cover card**: 2:3 cover, 6px radius, soft shadow; type badge top-left in Dawn; free-pages chip bottom-left on the scrim (or «Куплено» with a check); a 3px progress line along the bottom when the reader has started it; title and genre · language below.
- **Buttons**: 46px, 10px radius. Accent (Dawn) for the main action, Quiet (`surface-2`) for the rest, text links for minor actions. Press shrinks to 0.97.
- **Chips**: 34px, 8px radius, `surface-2`; selected chips fill with Dawn.
- **Paywall**: the cover dimmed behind a Dawn lock, a blurred halo of the cover behind it, the title, the remaining page count, the Buy button with the price, the test-mode tag and its note. After a test purchase the shackle lifts and the lock fades, then the page turns to the first paid page. This is the one authored motion moment.
- **Test-mode tag**: a pill with a gold dot and «Оплата в тестовом режиме», shown wherever a price appears and in the footer.
- **Empty shelf**: a line drawing of a shelf with three dashed outlines and the lark mark, a serif headline and one sentence. No buttons, and never a link to the admin.

## Depth and motion

Covers carry a soft offset shadow; popovers and sheets a larger one. Everything else is flat. Motion is short and ease-out: page turns slide 28–36px, sheets rise 40px, popovers drop 4px, the unlock lifts the shackle. Reduced motion turns all of it off.

## Do and don't

- **Do** keep Dawn for actions and state, nothing ornamental.
- **Do** show the test-mode tag wherever a price appears while payments are test-only.
- **Do** build shelves only from what the admin set and what this reader did. No view counts, ratings or "trending" claims.
- **Don't** link to the admin from any reader screen.
- **Don't** use emoji or Unicode characters as icons; take them from `assets/icons.svg`.
- **Don't** copy any real catalog's name, logo, colours, illustrations or copy.
