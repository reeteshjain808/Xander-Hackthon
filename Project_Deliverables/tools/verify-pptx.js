// Structural checks for a .pptx without PowerPoint: strict XML parsing (Edge DOMParser), relationships,
// content types, slide count, shape bounds, and a text dump for proofreading.
const fs = require('fs');
const path = require('path');
const JSZip = require(require.resolve('jszip', { paths: [require.resolve('pptxgenjs')] }));
const { chromium } = require(require('path').resolve(__dirname, '../../frontend/node_modules/@playwright/test'));

(async () => {
  const file = process.argv[2];
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
  const xmlParts = names.filter((n) => /\.(xml|rels)$/.test(n));
  const texts = {};
  for (const n of xmlParts) texts[n] = await zip.file(n).async('string');
  const issues = [];

  // 1. strict XML parsing in the browser
  const browser = await chromium.launch({ channel: 'msedge' });
  const page = await browser.newPage();
  const parseErrors = await page.evaluate((parts) => {
    const out = [];
    for (const [n, xml] of Object.entries(parts)) {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) out.push(n);
    }
    return out;
  }, texts);
  await browser.close();
  parseErrors.forEach((n) => issues.push(`XML does not parse: ${n}`));

  // 2. relationships point at existing parts
  for (const rels of xmlParts.filter((n) => n.endsWith('.rels'))) {
    const baseDir = path.posix.dirname(path.posix.dirname(rels)); // folder of the source part
    for (const m of texts[rels].matchAll(/<Relationship [^>]*Target="([^"]+)"[^>]*?(TargetMode="External")?\s*\/>/g)) {
      if (m[2]) continue;
      const target = m[1].startsWith('/') ? m[1].slice(1) : path.posix.normalize(path.posix.join(baseDir, m[1]));
      if (!zip.files[target]) issues.push(`${rels}: missing target ${target}`);
    }
  }

  // 3. content types cover every part
  const ct = texts['[Content_Types].xml'];
  const defaults = [...ct.matchAll(/<Default Extension="([^"]+)"/g)].map((m) => m[1].toLowerCase());
  const overrides = new Set([...ct.matchAll(/<Override PartName="\/([^"]+)"/g)].map((m) => m[1]));
  for (const n of names) {
    if (n === '[Content_Types].xml') continue;
    if (!overrides.has(n) && !defaults.includes(path.extname(n).slice(1).toLowerCase())) issues.push(`no content type for ${n}`);
  }

  // 4. slides, bounds, text
  const pres = texts['ppt/presentation.xml'];
  const [cx, cy] = pres.match(/<p:sldSz cx="(\d+)" cy="(\d+)"/).slice(1).map(Number);
  const slideCount = (pres.match(/<p:sldId /g) || []).length;
  const slides = names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]));
  if (slides.length !== slideCount) issues.push(`sldIdLst has ${slideCount} slides but ${slides.length} slide parts exist`);
  const dump = [];
  for (const sl of slides) {
    const x = texts[sl];
    for (const m of x.matchAll(/<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/g)) {
      const [ox, oy, w, h] = m.slice(1).map(Number);
      if (ox < 0 || oy < 0 || ox + w > cx + 1000 || oy + h > cy + 1000) issues.push(`${sl}: shape outside slide at ${ox},${oy} ${w}x${h}`);
    }
    const t = [...x.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(' | ');
    if (/undefined|NaN|\[object|lorem|TODO/i.test(t)) issues.push(`${sl}: suspicious text`);
    dump.push(`--- ${path.basename(sl)} ---\n${t}`);
  }
  const charts = names.filter((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n));
  const media = names.filter((n) => n.startsWith('ppt/media/'));
  fs.writeFileSync(file.replace(/\.pptx$/, '.text-dump.txt'), dump.join('\n'));
  console.log(`parts: ${names.length}, slides: ${slideCount}, charts: ${charts.length}, images: ${media.length}, notes: ${names.filter((n) => /notesSlide\d+\.xml$/.test(n)).length}`);
  console.log(issues.length ? 'ISSUES:\n' + issues.join('\n') : 'no structural issues found');
})();
