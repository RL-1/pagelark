// The fixture library: 11 published stories with art, used by the browser tests,
// the screenshots and `npm run dev:fixtures`. Never written into data/ or media/;
// the dev server serves these files in memory on top of the real (empty) site.
//
//   const { stories, media } = fixtureLibrary();      admin-shaped stories + Map(path -> bytes)
//   const files = await fixtureSiteFiles();           what a publish would put in data/ and media/

import { buildSiteFiles } from '../../js/core/sitebuild.js';
import { utf8 } from '../../js/core/bytes.js';
import { sampleStories } from './sample-stories.mjs';
import { sampleArt, svg, ink, lines, wave } from './art.mjs';

const DAY = 24 * 3600 * 1000;
export const FIXTURE_NOW = Date.UTC(2026, 11, 19, 9, 0, 0);
const ago = (d) => FIXTURE_NOW - d * DAY;

/* ---------- simple generated covers (600x900, flat inks on paper) ---------- */

const motifs = {
  moon: (a, b, p) => `
<rect width="600" height="900" ${ink(a)}/>
<circle cx="390" cy="250" r="120" fill="${p}"/>
<circle cx="440" cy="220" r="104" ${ink(a)}/>
<path d="M0 620 C 150 560 260 600 360 560 S 520 500 600 540 V900 H0 Z" ${ink(b)}/>
${wave(700, 600, 10, 60, p, 3, 0.45)}${wave(760, 600, 10, 70, p, 3, 0.35)}${wave(820, 600, 10, 80, p, 3, 0.25)}`,
  city: (a, b, p) => `
<rect width="600" height="900" ${ink(b, 0.5)}/>
<circle cx="150" cy="200" r="80" ${ink(a)}/>
${[[20, 420, 90], [120, 340, 70], [200, 470, 110], [320, 300, 80], [410, 400, 90], [500, 360, 100]].map(([x, y, w]) => `<rect x="${x}" y="${y}" width="${w}" height="${900 - y}" ${ink(a, 0.85)}/>`).join('')}
${Array.from({ length: 22 }, (_, i) => `<rect x="${40 + (i % 11) * 50}" y="${520 + Math.floor(i / 11) * 70 + (i * 37) % 40}" width="14" height="20" fill="${p}" fill-opacity="0.8"/>`).join('')}
<rect y="800" width="600" height="100" ${ink(b)}/>`,
  forest: (a, b, p) => `
<rect width="600" height="900" ${ink(b, 0.35)}/>
<circle cx="300" cy="300" r="150" ${ink(a, 0.6)}/>
${Array.from({ length: 9 }, (_, i) => { const x = i * 75 - 20; const h = 380 + ((i * 53) % 160); return `<path d="M${x} 900 L${x + 60} ${900 - h} L${x + 120} 900 Z" ${ink(i % 2 ? a : b, 0.9)}/>`; }).join('')}
<rect y="820" width="600" height="80" ${ink(a)}/>`,
  window: (a, b, p) => `
<rect width="600" height="900" ${ink(a)}/>
<rect x="120" y="170" width="360" height="480" rx="180" fill="${p}"/>
<rect x="120" y="170" width="360" height="480" rx="180" ${ink(b, 0.35)}/>
<path d="M300 170 V650 M120 420 H480" stroke="${a}" stroke-width="14"/>
<circle cx="380" cy="300" r="44" ${ink(b)}/>
<rect x="80" y="650" width="440" height="34" ${ink(b)}/>
${lines(60, 540, 740, 5, 30, p, 4, 0.35)}`,
  stairs: (a, b, p) => `
<rect width="600" height="900" fill="${p}"/>
${Array.from({ length: 8 }, (_, i) => `<rect x="${i * 70}" y="${860 - i * 80}" width="${600 - i * 70}" height="80" ${ink(i % 2 ? a : b, 0.85)}/>`).join('')}
<circle cx="120" cy="190" r="64" ${ink(a)}/>
<rect x="500" y="120" width="40" height="120" rx="20" ${ink(b)}/>`,
  rain: (a, b, p) => `
<rect width="600" height="900" ${ink(b)}/>
${Array.from({ length: 40 }, (_, i) => `<line x1="${(i * 97) % 600}" y1="${(i * 61) % 700}" x2="${(i * 97) % 600 - 20}" y2="${(i * 61) % 700 + 70}" stroke="${p}" stroke-width="3" stroke-opacity="0.45" stroke-linecap="round"/>`).join('')}
<path d="M140 560 Q300 400 460 560 Z" ${ink(a)}/>
<rect x="296" y="556" width="8" height="200" ${ink(a)}/>
<rect y="780" width="600" height="120" ${ink(a, 0.7)}/>`,
};

function cover(motif, a, b, paper, seed) {
  return svg(600, 900, paper, motifs[motif](a, b, paper), { seed, grain: 0.45 }).replace(/\n{2,}/g, '\n');
}

/* ---------- short stories (text kept brief: they exist to fill shelves) ---------- */

function pagesFrom(paras, n) {
  return Array.from({ length: n }, (_, i) => ({ text: `${paras[i % paras.length]}\n\n${paras[(i + 1) % paras.length]}` }));
}

const extra = [
  {
    slug: 'nochnoy-tramvay', title: 'Ночной трамвай до Лебяжьего', lang: 'ru', genre: 'mystery', type: 'novella',
    tags: ['город', 'ночь', 'трамвай'], accent: '#3b5aa8', cover: ['moon', '#26407e', '#d76d4f', '#eadfcd', 3],
    description: 'Последний трамвай уходит в 00:40 и ездит по маршруту, которого нет на схеме. Кондуктор помнит каждого пассажира, кроме одного.',
    paras: ['Трамвай пришёл без номера. Только табличка: «Лебяжье».', '— Билет до конца, — сказала Нина и сама удивилась, что знает, где конец.', 'За окнами шли улицы, которых она никогда не видела, хотя прожила в этом городе всю жизнь.'],
    pages: 9, free: 3, price: 25, featured: true, created: 3, updated: 3,
    // A serial: four chapters, the first free, the rest a few coins each.
    chapters: [{ title: 'Без номера', pages: 3 }, { title: 'Кондуктор', pages: 2 }, { title: 'Лебяжье', pages: 2 }, { title: 'Обратный билет', pages: 2 }],
    freeChapters: 1, chapterPrice: 9,
  },
  {
    slug: 'sad-na-kryshe', title: 'Сад на крыше', lang: 'ru', genre: 'romance', type: 'story',
    tags: ['весна', 'соседи'], accent: '#3e7a4a', cover: ['forest', '#3e7a4a', '#c9862f', '#efe6d2', 8],
    description: 'Ксения сажает помидоры на крыше девятиэтажки. Кто-то каждую ночь их поливает и оставляет записки.',
    paras: ['Записка была приколота к колышку бельевой прищепкой: «Им нужно больше солнца. И вам тоже».', 'Ксения огляделась. Крыша была пустой, только голуби и антенны.', 'Почерк был аккуратный, с завитком на букве «д».'],
    pages: 6, free: 6, price: 0, featured: true, created: 20, updated: 2, completion: 'complete',
  },
  {
    slug: 'letters-from-the-lighthouse', title: 'Letters from the Lighthouse', lang: 'en', genre: 'drama', type: 'novella',
    tags: ['sea', 'letters'], accent: '#2c6f7b', cover: ['window', '#2c6f7b', '#e3735e', '#efe6d8', 4],
    description: 'A keeper writes to a daughter who never answers. Thirty years later, the letters arrive all at once.',
    paras: ['The post boat came on Tuesdays, when the sea allowed it.', '“Dear Ellie,” he wrote, as he had every week, “the lamp is fine. I am fine. The gulls are not.”', 'He never posted the ones that said more than that.'],
    pages: 10, free: 4, price: 35, featured: true, created: 12, updated: 12,
  },
  {
    slug: 'dzerkalnyi-mist', title: 'Дзеркальний міст', lang: 'uk', genre: 'fantasy', type: 'novel',
    tags: ['міст', 'відображення'], accent: '#7a3f8f', cover: ['stairs', '#7a3f8f', '#d9a441', '#f1e7d6', 6],
    description: 'Хто перейде міст опівночі, зустріне на тому боці себе. Мирослава перейшла. Тепер їх двоє, і одна з них бреше.',
    paras: ['Міст був старий, кований, і в його поруччях відбивався зовсім інший місяць.', '— Ти запізнилася, — сказала дівчина з її обличчям.', 'Мирослава відступила на крок. Відображення — ні.'],
    pages: 14, free: 5, price: 59, featured: false, created: 30, updated: 1,
    chapters: [{ title: 'Міст', pages: 4 }, { title: 'Відображення', pages: 4 }, { title: 'Двоє', pages: 3 }, { title: 'Хто бреше', pages: 3 }],
    freeChapters: 2, chapterPrice: 19,
  },
  {
    slug: 'kofe-na-dvoikh', title: 'Кофе на двоих', lang: 'ru', genre: 'romance', type: 'story',
    tags: ['кофейня', 'дождь'], accent: '#a5482e', cover: ['rain', '#a5482e', '#2f3a52', '#efe2d1', 9],
    description: 'Он заказывает два капучино и всегда пьёт один. Бариста Алиса решает узнать, кого он ждёт.',
    paras: ['— Два капучино, — сказал он. — Второй можно не греть.', 'Алиса поставила чашки на поднос и впервые посмотрела ему в глаза.', 'За окном шёл дождь, и второй стул так и остался пустым.'],
    pages: 7, free: 2, price: 19, featured: true, created: 1, updated: 1,
  },
  {
    slug: 'the-quiet-detective', title: 'The Quiet Detective', lang: 'en', genre: 'mystery', type: 'novel',
    tags: ['village', 'case'], accent: '#5b5b2a', cover: ['city', '#3d3a2a', '#c9a347', '#ece3cf', 5],
    description: 'Inspector Hale never raises his voice. In a village where everyone talks, that is his advantage.',
    paras: ['Hale listened the way other people read: slowly, and twice.', '“You were at the fair,” he said. It was not a question.', 'The vicar folded his hands. “Everyone was at the fair.”'],
    pages: 12, free: 4, price: 45, featured: false, created: 45, updated: 6,
  },
  {
    slug: 'babusyna-shafa', title: 'Бабусина шафа', lang: 'uk', genre: 'drama', type: 'story',
    tags: ['родина', 'спогади'], accent: '#8a5a12', cover: ['window', '#8a5a12', '#2f4c8c', '#f2e8d6', 10],
    description: 'У шафі, яку ніхто не відчиняв двадцять років, лежить сукня, лист і квиток на потяг, що так і не поїхав.',
    paras: ['Шафа пахла лавандою і чимось солодким, наче старим печивом.', 'Квиток був на 14 травня 1979 року. Київ — Львів. Місце 23.', 'Мама взяла лист і довго не наважувалася його відкрити.'],
    pages: 5, free: 5, price: 0, featured: false, created: 8, updated: 8, completion: 'complete',
  },
  {
    slug: 'gorod-bez-teney', title: 'Город без теней', lang: 'ru', genre: 'fantasy', type: 'novella',
    tags: ['магия', 'солнце'], accent: '#b0501f', cover: ['moon', '#b0501f', '#2f4c8c', '#f0e4cf', 12],
    description: 'В Полдне никто не отбрасывает тени. Когда у мальчика-фонарщика она появляется, за ним приходит стража.',
    paras: ['Тень легла на мостовую, тонкая и тёмная, как пролитые чернила.', 'Ян замер. Люди вокруг замерли тоже.', '— Не двигайся, — прошептала старуха с корзиной. — Они уже идут.'],
    pages: 11, free: 3, price: 39, featured: false, created: 16, updated: 4,
  },
];

export function fixtureLibrary() {
  const art = sampleArt();
  const media = new Map(Object.entries(art).map(([name, text]) => [`media/${name}`, utf8(text)]));
  const stories = sampleStories.map((s, i) => ({
    ...s,
    id: `fx-${s.slug}`,
    status: 'published',
    type: i === 1 ? 'novel' : 'novella',
    featured: i !== 2,
    createdAt: ago(40 - i * 5),
    updatedAt: ago(i === 0 ? 5 : 40 - i * 5),
  }));
  extra.forEach((x, i) => {
    const path = `media/fx-${x.slug}.svg`;
    media.set(path, utf8(cover(...x.cover)));
    const story = {
      id: `fx-${x.slug}`, slug: x.slug, title: x.title, author: '', lang: x.lang, genre: x.genre, type: x.type, tags: x.tags,
      description: x.description, cover: path, accent: x.accent, price: x.price, currency: 'coin',
      completion: x.completion || 'ongoing',
      status: 'published', featured: x.featured, order: 10 + i,
      createdAt: ago(x.created), updatedAt: ago(x.updated) + 3600 * 1000,
    };
    const pages = pagesFrom(x.paras, x.pages);
    if (x.chapters) {
      // A serial: the pages are dealt out to chapters, the first few free.
      let at = 0;
      story.chapters = x.chapters.map((c, k) => {
        const free = k < x.freeChapters;
        const slice = pages.slice(at, at + c.pages);
        at += c.pages;
        return { id: `fx-${x.slug}-c${k + 1}`, title: c.title, free, price: free ? 0 : x.chapterPrice, pages: slice };
      });
      story.chapterPrice = x.chapterPrice;
    } else {
      story.freeUntil = x.free;
      story.pages = pages;
    }
    stories.push(story);
  });
  return { stories, media, collections: fixtureCollections() };
}

/** The rows the owner curated by hand for the home page. */
export function fixtureCollections() {
  return [
    { id: 'fx-col-night', title: 'Читать ночью', note: 'Выбор редакции: истории, от которых не уснёшь', slugs: ['nochnoy-tramvay', 'gorod-bez-teney', 'the-quiet-detective', 'posledniy-parom'], order: 1 },
    { id: 'fx-col-free', title: 'Можно прочитать целиком', note: '', slugs: ['sad-na-kryshe', 'babusyna-shafa'], order: 2 },
  ];
}

/**
 * data/ and media/ files for the fixture library, as Map(path -> Uint8Array).
 * `count` keeps only the first stories (and the collections still holding any),
 * for the sparse home pages: two, three and four stories.
 */
export async function fixtureSiteFiles({ count } = {}) {
  const lib = fixtureLibrary();
  const stories = count ? lib.stories.slice(0, count) : lib.stories;
  const keep = new Set(stories.map((s) => s.slug));
  const collections = lib.collections.map((c) => ({ ...c, slugs: c.slugs.filter((x) => keep.has(x)) })).filter((c) => c.slugs.length);
  const { media } = lib;
  const { files, missing } = await buildSiteFiles({ stories, collections, siteTitle: 'Pagelark', getMedia: async (p) => media.get(p) || null });
  if (missing.length) throw new Error('fixture media missing: ' + missing.join(', '));
  return files;
}

/** An empty site: what a freshly pushed repository serves before the first publish. */
export async function emptySiteFiles() {
  const { files } = await buildSiteFiles({ stories: [], siteTitle: 'Pagelark', getMedia: async () => null });
  return files;
}

/**
 * The sparse state the live site is really in: one published story, no cover art,
 * a long title and a page with nothing written on it.
 */
export function sparseLibrary() {
  return [{
    id: 'fx-one',
    slug: 'sorok-vosmaya-zima',
    title: 'Сорок восьмая зима на маяке у Чёрного мыса',
    author: 'Ирма Лунд',
    lang: 'ru',
    genre: 'drama',
    type: 'novella',
    featured: false,
    tags: ['маяк', 'зима'],
    description: 'Смотритель маяка считает зимы и письма, которые так и не отправил.',
    cover: '',
    accent: '#2c6f7b',
    price: 29,
    currency: 'star',
    freeUntil: 2,
    status: 'published',
    order: 1,
    createdAt: ago(3),
    updatedAt: ago(3),
    pages: [
      { text: 'Зима пришла в ночь на вторник и осталась до апреля.\n\n— Опять ты не спишь, — сказал бы отец, если бы был жив.' },
      { text: 'Свет маяка проходил сквозь снег, как нож сквозь молоко.' },
      { text: '' },
      { text: 'На столе лежали сорок восемь конвертов, по одному за зиму.' },
      { text: 'Весной он отправил первый.' },
    ].map((p, i) => ({ id: `one-${i}`, text: p.text, image: '', alt: '' })),
  }];
}

export async function sparseSiteFiles() {
  const { files } = await buildSiteFiles({ stories: sparseLibrary(), siteTitle: 'Pagelark', getMedia: async () => null });
  return files;
}
