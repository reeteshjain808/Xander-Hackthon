// Approximate visual preview of a pptxgenjs deck without PowerPoint: renders each slide's shapes, text (Calibri),
// pictures and tables from the slide XML into HTML in Edge, then writes contact sheets (4 slides per image).
// Charts are drawn as labelled boxes. Usage: node preview-pptx.js deck.pptx outDir
const fs = require('fs');
const path = require('path');
const JSZip = require(require.resolve('jszip', { paths: [require.resolve('pptxgenjs')] }));
const { chromium } = require(require('path').resolve(__dirname, '../../frontend/node_modules/@playwright/test'));

const RENDER = `(async ({ slides, theme, W }) => {
  const NS = { a: 'http://schemas.openxmlformats.org/drawingml/2006/main', p: 'http://schemas.openxmlformats.org/presentationml/2006/main', r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships' };
  const emu = (v) => (Number(v) || 0) * W / 12192000;
  const PT = W / 13.333 / 72;
  const map = { tx1: 'dk1', tx2: 'dk2', bg1: 'lt1', bg2: 'lt2' };
  const color = (el) => { if (!el) return null; const s = el.getElementsByTagNameNS(NS.a, 'srgbClr')[0]; if (s) return '#' + s.getAttribute('val');
    const c = el.getElementsByTagNameNS(NS.a, 'schemeClr')[0]; if (c) { const v = c.getAttribute('val'); return '#' + (theme[map[v] || v] || '999999'); } return null; };
  const kid = (el, ns, name) => el ? [...el.children].find((c) => c.namespaceURI === NS[ns] && c.localName === name) : null;
  const parse = (x) => new DOMParser().parseFromString(x, 'application/xml');
  document.body.style.margin = '0';
  const out = [];
  for (const sl of slides) {
    const box = document.createElement('div');
    box.style.cssText = 'position:relative;overflow:hidden;font-family:Calibri;width:' + W + 'px;height:' + (W * 7.5 / 13.333) + 'px;background:#fff';
    document.body.appendChild(box);
    const docs = [parse(sl.layout), parse(sl.xml)];
    const layoutPh = {};
    for (const sp of docs[0].getElementsByTagNameNS(NS.p, 'sp')) { const ph = sp.getElementsByTagNameNS(NS.p, 'ph')[0]; if (ph) layoutPh[ph.getAttribute('type') || ph.getAttribute('idx')] = sp; }
    for (const d of docs) { const bg = d.getElementsByTagNameNS(NS.p, 'bg')[0]; const c = bg && color(bg); if (c) box.style.background = c; }
    const draw = (sp, isLayout) => {
      const ph = sp.getElementsByTagNameNS(NS.p, 'ph')[0];
      if (isLayout && ph) return;
      const lsp = ph ? layoutPh[ph.getAttribute('type') || ph.getAttribute('idx')] : null;
      const xfrm = sp.getElementsByTagNameNS(NS.a, 'xfrm')[0] || sp.getElementsByTagNameNS(NS.p, 'xfrm')[0] || (lsp && lsp.getElementsByTagNameNS(NS.a, 'xfrm')[0]);
      if (!xfrm) return;
      const off = kid(xfrm, 'a', 'off'), ext = kid(xfrm, 'a', 'ext');
      const x = emu(off.getAttribute('x')), y = emu(off.getAttribute('y')), w = emu(ext.getAttribute('cx')), h = emu(ext.getAttribute('cy'));
      const el = document.createElement('div');
      el.style.cssText = 'position:absolute;box-sizing:border-box;left:' + x + 'px;top:' + y + 'px;width:' + w + 'px;height:' + h + 'px;';
      const spPr = kid(sp, 'p', 'spPr');
      const geom = spPr && spPr.getElementsByTagNameNS(NS.a, 'prstGeom')[0];
      const g = geom ? geom.getAttribute('prst') : 'rect';
      if (sp.localName === 'pic') {
        el.innerHTML = '<img src="' + sl.media[sp.getElementsByTagNameNS(NS.a, 'blip')[0].getAttributeNS(NS.r, 'embed')] + '" style="width:100%;height:100%;box-shadow:0 3px 10px rgba(0,0,0,.25)">';
      } else if (sp.localName === 'graphicFrame') {
        const tbl = sp.getElementsByTagNameNS(NS.a, 'tbl')[0];
        if (!tbl) { el.style.cssText += 'border:2px dashed #6d28d9;background:#f5f3ff;color:#6d28d9;display:flex;align-items:center;justify-content:center;font-size:' + (14 * PT) + 'px'; el.textContent = 'native chart'; }
        else {
          const cols = [...tbl.getElementsByTagNameNS(NS.a, 'gridCol')].map((c) => emu(c.getAttribute('w')));
          let html = '<table style="border-collapse:collapse;table-layout:fixed;width:100%">' + cols.map((c) => '<col style="width:' + c + 'px">').join('');
          for (const tr of tbl.getElementsByTagNameNS(NS.a, 'tr')) {
            html += '<tr style="height:' + emu(tr.getAttribute('h')) + 'px">';
            for (const tc of tr.getElementsByTagNameNS(NS.a, 'tc')) {
              const r = tc.getElementsByTagNameNS(NS.a, 'rPr')[0]; const sz = r && r.getAttribute('sz') ? r.getAttribute('sz') / 100 : 12;
              const fill = color(kid(tc, 'a', 'tcPr') && kid(kid(tc, 'a', 'tcPr'), 'a', 'solidFill'));
              html += '<td style="border:1px solid #e5e7eb;padding:' + (0.08 * W / 13.333) + 'px;font-size:' + sz * PT + 'px;' + (fill ? 'background:' + fill + ';' : '') + 'color:' + (color(r && kid(r, 'a', 'solidFill')) || '#1f2937') + ';font-weight:' + (r && r.getAttribute('b') === '1' ? 700 : 400) + '">' + [...tc.getElementsByTagNameNS(NS.a, 't')].map((t) => t.textContent).join('') + '</td>';
            }
            html += '</tr>';
          }
          el.innerHTML = html + '</table>';
        }
      } else {
        const fill = spPr && kid(spPr, 'a', 'solidFill');
        const fc = color(fill);
        if (g === 'line') {
          const ln = kid(spPr, 'a', 'ln'); el.style.height = '0px'; el.style.borderTop = Math.max(1, emu((ln && ln.getAttribute('w')) || 12700)) + 'px ' + (ln && ln.getElementsByTagNameNS(NS.a, 'prstDash')[0] ? 'dashed ' : 'solid ') + (color(ln) || '#999');
        } else {
          if (fc) el.style.background = fc;
          if (g === 'roundRect') el.style.borderRadius = Math.min(w, h) * 0.08 + 'px';
          if (g === 'ellipse') el.style.borderRadius = '50%';
        }
        const tx = kid(sp, 'p', 'txBody');
        if (tx) {
          const bp = kid(tx, 'a', 'bodyPr');
          const ins = (k, d) => emu(bp && bp.getAttribute(k) !== null ? bp.getAttribute(k) : d);
          el.style.padding = ins('tIns', 45720) + 'px ' + ins('rIns', 91440) + 'px ' + ins('bIns', 45720) + 'px ' + ins('lIns', 91440) + 'px';
          el.style.display = 'flex'; el.style.flexDirection = 'column';
          const anchor = (bp && bp.getAttribute('anchor')) || (lsp && lsp.getElementsByTagNameNS(NS.a, 'bodyPr')[0] && lsp.getElementsByTagNameNS(NS.a, 'bodyPr')[0].getAttribute('anchor')) || 't';
          el.style.justifyContent = anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start';
          const ldef = lsp && lsp.getElementsByTagNameNS(NS.a, 'defRPr')[0];
          for (const p of tx.getElementsByTagNameNS(NS.a, 'p')) {
            const pe = document.createElement('div');
            const pPr = kid(p, 'a', 'pPr');
            const algn = (pPr && pPr.getAttribute('algn')) || (lsp && lsp.getElementsByTagNameNS(NS.a, 'lvl1pPr')[0] && lsp.getElementsByTagNameNS(NS.a, 'lvl1pPr')[0].getAttribute('algn'));
            pe.style.textAlign = algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : 'left';
            pe.style.lineHeight = '1.2';
            const aft = pPr && pPr.getElementsByTagNameNS(NS.a, 'spcAft')[0];
            if (aft) pe.style.marginBottom = (aft.getElementsByTagNameNS(NS.a, 'spcPts')[0].getAttribute('val') / 100) * PT + 'px';
            const bu = pPr && pPr.getElementsByTagNameNS(NS.a, 'buChar')[0];
            let html = bu ? '<span style="display:inline-block;width:1.1em">•</span>' : '';
            const runs = [...p.children].filter((c) => c.localName === 'r' || c.localName === 'fld');
            if (!runs.length) { const e = kid(p, 'a', 'endParaRPr'); pe.style.fontSize = ((e && e.getAttribute('sz')) || 1800) / 100 * PT + 'px'; pe.innerHTML = '&nbsp;'; }
            for (const r of runs) {
              const rp = kid(r, 'a', 'rPr');
              const sz = (rp && rp.getAttribute('sz')) || (ldef && ldef.getAttribute('sz')) || 1800;
              const b = (rp && rp.getAttribute('b')) || (ldef && ldef.getAttribute('b'));
              const it = rp && rp.getAttribute('i') === '1';
              const c = color(rp && kid(rp, 'a', 'solidFill')) || color(ldef && kid(ldef, 'a', 'solidFill')) || '#1f2937';
              const t = r.localName === 'fld' ? String(sl.n) : (kid(r, 'a', 't') || {}).textContent || '';
              html += '<span style="font-size:' + sz / 100 * PT + 'px;font-weight:' + (b === '1' ? 700 : 400) + ';font-style:' + (it ? 'italic' : 'normal') + ';color:' + c + '">' + t.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</span>';
            }
            if (bu) pe.style.paddingLeft = '1.1em', pe.style.textIndent = '-1.1em';
            pe.innerHTML = html || pe.innerHTML;
            el.appendChild(pe);
          }
          // overflow marker: content taller than the box
          requestAnimationFrame(() => {});
        }
      }
      box.appendChild(el);
      if (el.scrollHeight > el.clientHeight + 2 && sp.localName === 'sp') { el.style.outline = '3px solid red'; out.push('slide ' + sl.n + ': text overflows "' + el.textContent.slice(0, 50) + '"'); }
    };
    for (const sp of docs[0].getElementsByTagNameNS(NS.p, 'spTree')[0].children) if (['sp', 'pic'].includes(sp.localName)) draw(sp, true);
    for (const sp of docs[1].getElementsByTagNameNS(NS.p, 'spTree')[0].children) if (['sp', 'pic', 'graphicFrame'].includes(sp.localName)) draw(sp, false);
  }
  return out;
})`;

(async () => {
  const [file, outDir] = process.argv.slice(2);
  fs.mkdirSync(outDir, { recursive: true });
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const read = (n) => zip.file(n).async('string');
  const themeXml = await read('ppt/theme/theme1.xml');
  const theme = {};
  for (const k of ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6']) theme[k] = (themeXml.match(new RegExp(`<a:${k}><a:srgbClr val="([0-9A-F]{6})"`)) || [])[1];
  const pres = await read('ppt/presentation.xml');
  const presRels = await read('ppt/_rels/presentation.xml.rels');
  const ids = [...pres.matchAll(/<p:sldId [^>]*r:id="(rId\d+)"/g)].map((m) => m[1]);
  const slides = [];
  for (let i = 0; i < ids.length; i++) {
    const target = presRels.match(new RegExp(`Id="${ids[i]}"[^>]*Target="([^"]+)"`))[1];
    const sp = 'ppt/' + target;
    const rels = await read(sp.replace('slides/', 'slides/_rels/') + '.rels');
    const media = {};
    for (const m of rels.matchAll(/Id="(rId\d+)"[^>]*Target="\.\.\/media\/([^"]+)"/g)) media[m[1]] = 'data:image/png;base64,' + (await zip.file('ppt/media/' + m[2]).async('base64'));
    const layout = 'ppt/slideLayouts/' + rels.match(/Target="\.\.\/slideLayouts\/([^"]+)"/)[1];
    slides.push({ n: i + 1, xml: await read(sp), layout: await read(layout), media });
  }
  const browser = await chromium.launch({ channel: 'msedge' });
  const W = 1200;
  const page = await browser.newPage({ viewport: { width: W, height: 700 } });
  await page.setContent('<html><body></body></html>');
  const issues = await page.evaluate(`(${RENDER})(${JSON.stringify({ slides, theme, W })})`);
  const boxes = await page.$$('body > div');
  for (let i = 0; i < boxes.length; i += 4) {
    const grid = await browser.newPage({ viewport: { width: W * 2 + 30, height: Math.round((W * 7.5 / 13.333) * 2 + 30) } });
    const shots = [];
    for (let j = i; j < Math.min(i + 4, boxes.length); j++) shots.push((await boxes[j].screenshot()).toString('base64'));
    await grid.setContent('<body style="margin:0;background:#888;display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:10px">' + shots.map((b) => `<img src="data:image/png;base64,${b}" style="width:${W}px">`).join('') + '</body>');
    const name = path.join(outDir, `sheet-${String(i / 4 + 1).padStart(2, '0')}-slides-${i + 1}-${Math.min(i + 4, boxes.length)}.png`);
    await grid.screenshot({ path: name, fullPage: true });
    await grid.close();
    console.log(name);
  }
  console.log(issues.length ? 'OVERFLOW:\n' + issues.join('\n') : 'no text overflow detected');
  await browser.close();
})();
