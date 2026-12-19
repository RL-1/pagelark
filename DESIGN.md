---
name: Pagelark
description: Illustrated short stories in a confectioner's box, read page by page on a phone.
colors:
  lid-bordeaux: "#4b1527"
  lid-rim: "#5e1d33"
  lid-ink: "#f6e3da"
  foil-gold: "#cda552"
  foil-ink: "#3a2408"
  tray-rose: "#ecccc4"
  cup-rose: "#dcaea5"
  ink-wine: "#34101c"
  muted-wine: "#74384a"
  field-blush: "#f8ebe6"
  page-white: "#fcf8f5"
  page-ink: "#271a1e"
  page-sepia: "#f3e7cf"
  page-night: "#141012"
  focus-blue: "#1e5a8c"
  spot-ferry-teal: "#2c6f7b"
  spot-glass-amber: "#c45a24"
  spot-bakery-plum: "#74386f"
typography:
  display:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "31px"
    fontWeight: 500
    lineHeight: 1.1
    letterSpacing: "-0.015em"
  piece-name:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "17px"
    fontWeight: 500
    lineHeight: 1.25
  reading:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 1.62
  ui:
    fontFamily: "Onest, -apple-system, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Onest, -apple-system, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.2
rounded:
  cover: "3px 7px 7px 3px"
  field: "14px"
  sheet: "22px"
  pill: "999px"
spacing:
  gutter: "16px"
  tray-gap-row: "26px"
  tray-gap-col: "14px"
components:
  button-spot:
    backgroundColor: "{colors.spot-ferry-teal}"
    textColor: "#ffffff"
    rounded: "{rounded.pill}"
    height: "48px"
    padding: "0 22px"
  button-lid:
    backgroundColor: "{colors.lid-bordeaux}"
    textColor: "{colors.lid-ink}"
    rounded: "{rounded.pill}"
    height: "48px"
  chip-selected:
    backgroundColor: "{colors.lid-bordeaux}"
    textColor: "{colors.lid-ink}"
    rounded: "{rounded.pill}"
    height: "38px"
  search-field:
    backgroundColor: "{colors.field-blush}"
    textColor: "{colors.ink-wine}"
    rounded: "{rounded.field}"
    height: "48px"
---

# Design System: Pagelark

## Overview

**Creative North Star: "The Assortment Box"**

The catalog works like the key card inside a box of sweets. A bordeaux box-board lid carries a gold foil mark, a rose tray sits below it, and each story sits in its own pleated cup like one piece of the assortment. Every story has its own wrapper-foil colour, and that colour goes wherever the story goes: the cup tint, the band behind the cover, its buttons, the drop cap, the progress line and the ribbon on its paywall.

The box look stays in the frame and out of the reading column. In the reader the page is plain paper (white, sepia or night), set the way a book is set: Literata at a real line length, indented paragraphs, a drop cap on the opening page, a page number at the foot. The paid part of a story is a box tied with flat satin ribbon in the story's colour and sealed in solid gold foil with the price on it.

**Key Characteristics:**
- Bordeaux lid, rose tray, solid gold foil, and one spot colour per story.
- Literata for everything a reader reads, italic for story names; Onest only for interface labels.
- No boxed cards: stories sit in cups, separated by space and hairlines.
- One set of marks for state: ribbon flag = where you stopped, foil seal = bought, sealed ribbon = locked.

## Colors

The palette is committed and splits in two: saturated box materials in the frame, quiet paper in the reading column.

### Primary
- **Box-board Bordeaux** (lid-bordeaux): the lid band on every reader screen and the admin top bar, plus selected chips and the lid button. A darker rim band (lid-rim) runs along the bottom of the lid.
- **Gold Foil** (foil-gold): the wordmark, the mark, purchase seals and the admin's publish button.

### Secondary
- **Wrapper Foils** (spot-ferry-teal, spot-glass-amber, spot-bakery-plum, or any colour the admin picks): each story's own colour, set as `--spot`. It colours that story's primary button, cover band, ribbon, progress fill, page ticks and drop cap. In the dark theme, text uses a lighter mix of it (`--spot-text`).

### Neutral
- **Rose Tray** (tray-rose): the background of the catalog, story page and library in the light theme. Sepia swaps it for kraft and dark for a near-black plum.
- **Cup Rose** (cup-rose): the pleated cup behind each cover, tinted 20% toward the story's spot colour.
- **Wine Ink** (ink-wine) and **Muted Wine** (muted-wine): main and secondary text on the tray.
- **Page White, Sepia and Night** (page-white, page-sepia, page-night) with **Page Ink** (page-ink): the reading page in each theme.
- **Focus Blue** (focus-blue): focus rings, and nothing else.

### Named Rules
**The Wrapper Rule.** A story's spot colour appears only on that story's own surfaces. Shared chrome stays bordeaux and gold.
**The Solid Foil Rule.** Gold foil is a flat fill with an engraved rim line. It never gets a metallic gradient or a highlight.

## Typography

**Display Font:** Literata (variable, optical sizes 7–72, self-hosted, Cyrillic and Latin)
**Body Font:** Literata
**Label Font:** Onest

**Character:** A contemporary book face, used the way a printed book uses it. A plain, friendly sans handles the controls, so the interface never competes with the story.

### Hierarchy
- **Display** (500, 30–31px, line height 1.1): page titles and story titles.
- **Story name** (italic 500, 17px, line height 1.25): story names in the catalog, library and admin list, the way names are printed on a key card.
- **Reading** (400, 16–24px set by the reader, default 18px, line height 1.62): page text. Maximum width 34em; paragraphs indented 1.3em with no gap between them; hyphenation on.
- **UI** (Onest 400–600, 14–15px): buttons, chips and fields.
- **Label** (Onest 500, 12.5–13px, sentence case, no letter-spacing): field labels, label-grid terms and section labels.

### Named Rules
**The Reader Owns the Size Rule.** Reading text size comes only from the reader's setting (`--read-size`). Nothing on the page may fix it.

## Layout

The layout is built for phones first. Side margins are 16px (20–24px in the reader), plus the safe-area insets on every edge.

- **Catalog:** two columns on phones, three from 640px, four from 980px, inside a 1120px container.
- **Story page:** the cover stacks above the details on phones. From 900px it becomes two columns, with a sticky cover panel beside the details.
- **Reader:** a fixed full-screen layout with a top bar, the scrolling page, and a bottom bar holding the progress track. Tapping the middle of the page hides both bars.
- **Admin:** three columns at 1280px: the story list (270px), the editor, and a 400px phone preview. The preview hides below 1100px, and everything stacks below 760px.

## Elevation & Depth

Depth comes from physical objects, not panels. Covers cast a soft, layered shadow and show a crease at the spine. Sheets rise from the bottom with a soft shadow. Everything else is flat and separated by tone and hairlines.

### Shadow Vocabulary
- **Cover** (`0 1px 1px rgba(20,14,16,.2), 0 6px 14px -6px rgba(20,14,16,.45), 0 18px 30px -18px rgba(20,14,16,.5)`): book covers in the catalog, story page, library and paywall.
- **Sheet** (`0 -10px 40px rgba(20,14,16,.35)`): bottom sheets.
- **Ribbon** (`0 2px 4px -1px rgba(20,14,16,.45)`): the paywall ribbon bands.

## Shapes

Covers are 2:3, with book corners: tight at the spine and softer at the outer edge (3px 7px 7px 3px). Buttons and chips are pills (999px). Fields are rounded at 14px, sheets at 22px. The pleated cup is a hand-made scalloped mask (`assets/cup.svg`) with fine pleat lines.

## Components

### Buttons
- **Shape:** pill, 48px tall.
- **Spot (primary):** the story's colour with white text. Used for Read, Continue and Buy.
- **Lid:** bordeaux with light text, for actions that don't belong to one story.
- **Quiet:** transparent with a 1.5px hairline ring, for secondary actions.
- **Press:** shrinks to 0.97.

### Chips
- **Style:** a pill outlined by a 1.25px hairline on the tray.
- **State:** a selected chip fills with bordeaux in the light theme and with wine ink in the dark theme. Genre and language filters share one scrolling row, split by a hairline; language chips toggle on and off.

### Inputs / Fields
- **Style:** a blush field with no border, a faint inner shadow and a 14px radius.
- **Focus:** a 2px focus-blue outline.

### Navigation
- **Lid bar:** the mark and the italic gold wordmark on the left; "Мои покупки" (with a ribbon icon) and the language and theme button on the right. Below 380px the slim lid shows only the icon.

### Paywall (signature)
The cover, dimmed, is crossed by two flat satin bands in the story's colour, with bow tails and a solid gold seal showing the price. After a test purchase the bands slide off, staying opaque until near the end of their travel. The seal lifts away and the page turns to the first paid page. The test-mode tag always appears with it.

### Test-mode tag
A small pill with a dot and the words "Оплата в тестовом режиме", shown wherever a price appears.

## Do's and Don'ts

### Do:
- **Do** give every new story a spot colour and let it carry that story's surfaces.
- **Do** keep the reading page plain: no ornaments inside the text except the scene break and the opening drop cap.
- **Do** show the test-mode tag on every screen with a price, as long as payments are test-only.
- **Do** take icons from the project sprite (`assets/icons.svg`).

### Don't:
- **Don't** put stories in bordered cards. Use the cup and space.
- **Don't** use gradient or metallic foil. Gold is always solid.
- **Don't** link to the admin from any reader screen.
- **Don't** use emoji or Unicode characters as icons.
