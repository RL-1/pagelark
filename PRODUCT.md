# Product

<!-- impeccable:product-schema 1 -->

> Written by a build agent with no answer channel to the owner. Every fact below comes from the owner's written brief; items marked *(inferred)* are the agent's reading of it and should be confirmed.

## Platform

web

## Stack

Static HTML + CSS + vanilla JS modules, no build step (pinned by the brief: the admin must publish from the browser to GitHub Pages without a server). Data in `data/catalog.json` and `data/stories/<slug>.json`, images in `media/`.

## Users

- **Readers:** people reading short illustrated stories (romance, drama, fantasy) on a phone, mostly in short sessions *(inferred: evenings, commute, in bed)*. Languages: RU, UK, EN.
- **Owner/admin:** one person who writes or pastes stories, picks the free/paid boundary, and publishes the site from a desktop browser.

## Product Purpose

A website for reading linear illustrated stories page by page. The first pages of each story are free; the admin chooses the page after which the paid part starts. Success: a reader finishes the free pages, reaches the paywall wanting more, and can unlock the rest (test purchases for now).

## Positioning

An original story-reading site; it must not copy any existing app's name, art, characters or look. *(inferred)* Its difference is that it is a self-publishable static site: one person runs the whole catalog from an in-browser admin, with no server.

## Operating Context

- Hosted on GitHub Pages; no backend, no Telegram.
- Admin publishes with a GitHub fine-grained token kept only in that browser's localStorage.
- Purchases, coins and reading plans are test-only and stored in the reader's browser.

## Capabilities and Constraints

- Linear stories only, no branching.
- Paywall is not real protection on a static site (paid pages are downloadable JSON); acceptable while payments are test-only.
- Payment code sits behind a small provider interface so a real provider can be added later.
- UI in RU / UK / EN with a switcher; stories carry their own language field.
- Admin link stays out of the reader UI.
- Coin economy: packs and monthly/yearly reading plans priced in USD, one ladder where every step makes a coin cheaper (see README, «The coin economy»).
- Open: real payment provider, domain.

## Brand Commitments

- Name: Pagelark (chosen by the build agent; alternates offered to the owner).
- Brief asks for a warm, book-like identity with good serif reading type, generous measure and leading, tactile covers; it must not look AI-made or templated.
- Owner's follow-up: the layout should feel like a manga/webtoon catalog site (remanga.org named as the reference): dark-first, cover shelves, filter panel, title page with backdrop. Patterns only; nothing of that site's name, logo, colours, art or copy.
- Owner's second follow-up (2026-12-19), with an attached screenshot of another product's pricing section: make the interface "like a perfect UI", in black tones and prettier than it was. Craft only — very large soft radii, big calm cards, separation by tone, a dot-matrix meter as the motif, numbers leading, full pill buttons, far less colour. Nothing of that page's content, layout or copy.

- Owner's third follow-up (2026-12-22): redesign on the craft of the ElevenLabs website (warm white ground, light Inter headlines, black pills, grey trays, grainy colour orbs), payments the way such products sell (plans, credits, top-ups), and pages that flip continuously through chapters. Then: a proper logo and coin, a coin economy, the admin in the same style, and title-page details from Remanga. Patterns and craft only; nothing of either site's name, logo, art, fonts or copy.

## Evidence on Hand

None on the live site: the owner asked to remove the three sample stories, so the catalog ships empty and fills only from the admin. A fixture library in `tests/fixtures/` exists for tests and screenshots only. No real authors, reviews, reader counts or ratings exist; none may be invented, so shelves use only admin fields (featured, type, dates) and the reader's own progress.

## Product Principles

1. Reading comes first: the text page is the product; chrome gets out of the way.
2. Honest about money: test mode is always visibly labelled; nothing implies a real charge.
3. One-person operable: everything the owner does fits in the browser admin.
4. Phone-first: iPhone safe areas, swipe and tap, no layout surprises at 360px.

## Accessibility & Inclusion

Light interface by default (reader and workshop), dark as an option; sepia inside the reader. Adjustable font size and three reading themes (light, sepia, dark). Body text contrast at least 4.5:1 in every theme. Cyrillic must render in the chosen faces.
