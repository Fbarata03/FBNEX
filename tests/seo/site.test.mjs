// The public website as search engines and AI assistants read it: every page has its own title and
// description, a canonical URL, its language twin (hreflang both ways), valid JSON-LD and an h1;
// the sitemap lists only pages that exist; robots.txt keeps the dashboard out and lets crawlers in.
// Run: node --test tests/seo/site.test.mjs (after node tools/site-pages.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'apps', 'site');
const ORIGIN = 'https://fbnex.com';
const fileFor = (url) => {
  const path = url.replace(ORIGIN, '');
  return join(SITE, path.endsWith('/') ? `${path}index.html` : path);
};

const sitemap = readFileSync(join(SITE, 'sitemap.xml'), 'utf8');
const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const pages = urls.filter((u) => u.endsWith('/')).map((url) => ({ url, html: readFileSync(fileFor(url), 'utf8') }));
const one = (html, re) => html.match(re)?.[1] ?? null;

test('the sitemap lists the public pages in both languages, and every one exists', () => {
  assert.ok(urls.length >= 18, `only ${urls.length} URLs`);
  for (const url of urls) assert.ok(existsSync(fileFor(url)), `missing file for ${url}`);
  for (const slug of ['', 'features/', 'pricing/', 'docs/', 'about/', 'alternatives/vercel/', 'alternatives/netlify/', 'alternatives/railway/']) {
    assert.ok(urls.includes(`${ORIGIN}/${slug}`), `no Portuguese ${slug}`);
    assert.ok(urls.includes(`${ORIGIN}/en/${slug}`), `no English ${slug}`);
  }
  assert.ok(!urls.some((u) => u.includes('/apps/')), 'the dashboard is never in the sitemap');
});

test('every page has its own title and description, a canonical URL and an h1', () => {
  const titles = new Set();
  const descriptions = new Set();
  for (const { url, html } of pages) {
    const title = one(html, /<title>([^<]+)<\/title>/);
    const description = one(html, /<meta name="description" content="([^"]+)"/);
    assert.ok(title && title.length <= 70, `${url}: title missing or longer than 70 characters (${title?.length})`);
    assert.ok(description && description.length >= 70 && description.length <= 200, `${url}: description length ${description?.length}`);
    assert.ok(!titles.has(title), `${url}: title used twice`);
    assert.ok(!descriptions.has(description), `${url}: description used twice`);
    titles.add(title); descriptions.add(description);
    assert.equal(one(html, /<link rel="canonical" href="([^"]+)"/), url, `${url}: canonical`);
    assert.ok(/<h1[^>]*>[^<]+/.test(html), `${url}: no h1`);
    assert.ok(/<meta property="og:title"/.test(html) && /<meta name="twitter:card"/.test(html), `${url}: social cards`);
    assert.ok(/<html lang="(pt-PT|en)"/.test(html), `${url}: html lang`);
  }
});

test('each page links to its language twin, and the twin links back (hreflang)', () => {
  const byUrl = new Map(pages.map((p) => [p.url, p.html]));
  for (const { url, html } of pages) {
    const pt = one(html, /hreflang="pt-PT" href="([^"]+)"/);
    const en = one(html, /hreflang="en" href="([^"]+)"/);
    assert.ok(pt && en && /hreflang="x-default"/.test(html), `${url}: hreflang set`);
    assert.ok([pt, en].includes(url), `${url}: is not one of its own alternates`);
    for (const twin of [pt, en]) {
      assert.ok(byUrl.has(twin), `${url}: twin ${twin} is not a listed page`);
      assert.ok(byUrl.get(twin).includes(`href="${url}"`), `${twin} does not link back to ${url}`);
    }
  }
});

test('structured data is valid JSON-LD with the organisation and the product and its prices', () => {
  for (const { url, html } of pages) {
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
    assert.ok(blocks.length, `${url}: no JSON-LD`);
    const graph = blocks.flatMap((b) => JSON.parse(b)['@graph'] ?? []);
    const types = graph.map((n) => n['@type']);
    assert.ok(types.includes('Organization') && types.includes('SoftwareApplication'), `${url}: ${types}`);
    const app = graph.find((n) => n['@type'] === 'SoftwareApplication');
    assert.deepEqual(app.offers.map((o) => `${o.name}:${o.price}:${o.priceCurrency}`), ['Site:4:EUR', 'Starter:9:EUR', 'Pro:19:EUR', 'Business:39:EUR'], url);
    const faq = graph.find((n) => n['@type'] === 'FAQPage');
    if (faq) {
      // Every question in the structured data is also visible on the page.
      for (const q of faq.mainEntity) assert.ok(html.includes(q.name.replace(/&/g, '&amp;')) || html.includes(q.name), `${url}: FAQ "${q.name}" not visible`);
    }
  }
});

test('robots.txt keeps the dashboard out, lets search and AI crawlers in, and points to the sitemap', () => {
  const robots = readFileSync(join(SITE, 'robots.txt'), 'utf8');
  for (const bot of ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'PerplexityBot', 'GPTBot']) assert.match(robots, new RegExp(`User-agent: ${bot}\\b`));
  const groups = robots.split(/\n\s*\n/).filter((g) => /User-agent:/.test(g));
  for (const g of groups) {
    assert.match(g, /Disallow: \/apps\//, 'every group keeps the dashboard out');
    assert.doesNotMatch(g, /Disallow: \/\s*$/m, 'no group blocks the whole site');
  }
  // GPTBot (training) sits in its own group, apart from OAI-SearchBot (search).
  const gpt = groups.find((g) => /User-agent: GPTBot/.test(g));
  assert.ok(gpt && !/OAI-SearchBot/.test(gpt));
  assert.match(robots, /^Sitemap: https:\/\/fbnex\.com\/sitemap\.xml$/m);
});

test('llms.txt describes FBNEX with the same prices and links only to listed pages', () => {
  const llms = readFileSync(join(SITE, 'llms.txt'), 'utf8');
  assert.match(llms, /^# FBNEX/);
  for (const price of ['Site 4 €', 'Starter 9 €', 'Pro 19 €', 'Business 39 €']) assert.ok(llms.includes(price), price);
  for (const [, link] of llms.matchAll(/\]\((https:\/\/fbnex\.com[^)]+)\)/g)) assert.ok(urls.includes(link), `llms.txt links to ${link}, not in the sitemap`);
});

test('no page leaks private data or the dashboard', () => {
  for (const { url, html } of pages) {
    assert.doesNotMatch(html, /sk_live_|rk_live_|whsec_|service_role|felibarata03|\+351 ?9\d{2}/, `${url}: private data`);
    // The owner's GitHub repository is never shown or linked on the public site.
    assert.doesNotMatch(html, /github\.com\/Fbarata03/i, `${url}: links the repository`);
  }
  for (const file of ['llms.txt', 'termos.html', 'privacidade.html']) {
    assert.doesNotMatch(readFileSync(join(SITE, file), 'utf8'), /github\.com\/Fbarata03/i, `${file}: links the repository`);
  }
});
