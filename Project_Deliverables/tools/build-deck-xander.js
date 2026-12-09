/* Builds Team_Xander_AI_Presentation.pptx (16 slides) from real figures in screenshots/live-data.json.
   Usage: node build-deck-xander.js <deliverablesDir>
   No screenshots are needed: every slide is drawn with native shapes, tables and charts. */
const path = require('path');
const pptxgen = require('pptxgenjs');
const { applyTheme } = require('./apply_theme.js');

const DIR = process.argv[2] || '..';
const OUT = path.join(DIR, 'Team_Xander_AI_Presentation.pptx');
const D = require(path.join(DIR, 'screenshots', 'live-data.json'));

const THEME = {
  name: 'Team Xander AI',
  headFontFace: 'Calibri',
  bodyFontFace: 'Calibri',
  colors: {
    dk1: '1F2937', lt1: 'FFFFFF', dk2: '1E1B4B', lt2: 'F5F3FF',
    accent1: '6D28D9', accent2: '0D9488', accent3: 'E11D48', accent4: 'D97706', accent5: '2563EB', accent6: '64748B',
    hlink: '6D28D9', folHlink: '7C3AED',
  },
};
const HEX = THEME.colors;
const MUTED = '64748B';
const PALE = 'F5F3FF';

const pres = new pptxgen();
pres.layout = 'LAYOUT_WIDE'; // 13.333 x 7.5 in
pres.title = 'Insight Reports - Team Xander AI';
pres.subject = 'Project presentation';
pres.author = 'Team Xander AI';
pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
const C = pres.SchemeColor;
const SW = 13.333, SH = 7.5;

// ---------- build-time layout checks ----------
const problems = [];
function inBounds(name, x, y, w, h) {
  if (x < 0 || y < 0 || x + w > SW + 0.001 || y + h > SH + 0.001) problems.push(`${name}: outside slide (${x},${y},${w},${h})`);
}
function fits(name, text, w, h, size, spacing = 1.2) {
  const cpl = Math.max(1, Math.floor(((w - 0.2) * 72) / (size * 0.5)));
  const lines = String(text).split('\n').reduce((n, p) => n + Math.max(1, Math.ceil(p.length / cpl)), 0);
  const need = (lines * size * spacing) / 72 + 0.1;
  if (need > h + 0.02) problems.push(`${name}: text needs ~${need.toFixed(2)}in, box is ${h}in`);
}

// ---------- masters ----------
pres.defineSlideMaster({
  title: 'DARK',
  background: { color: HEX.dk2 },
  objects: [
    { rect: { x: 0, y: 0, w: 0.28, h: SH, fill: { color: HEX.accent1 } } },
  ],
});
pres.defineSlideMaster({
  title: 'CONTENT',
  background: { color: 'FFFFFF' },
  objects: [
    { rect: { x: 0, y: 0, w: SW, h: 0.12, fill: { color: HEX.accent1 } } },
    { placeholder: { options: { name: 'title', type: 'title', x: 0.6, y: 0.3, w: 12.13, h: 0.8, fontSize: 34, bold: true, color: C.text2, valign: 'middle', margin: 0 }, text: '' } },
    { text: { text: 'Team Xander AI  ·  Insight Reports', options: { x: 0.6, y: 7.05, w: 8, h: 0.3, fontSize: 10, color: MUTED, margin: 0 } } },
  ],
  slideNumber: { x: 12.23, y: 7.05, w: 0.5, h: 0.3, fontSize: 10, color: MUTED, align: 'right' },
});

// ---------- helpers ----------
function text(slide, str, o) {
  const name = o.name || String(str).slice(0, 30);
  inBounds(name, o.x, o.y, o.w, o.h);
  if (!o.noFit) fits(name, str, o.w, o.h, o.fontSize || 14);
  const { name: _n, noFit, ...rest } = o;
  slide.addText(str, { isTextBox: true, margin: 0, valign: 'top', fontSize: 14, color: C.text1, objectName: name, ...rest });
}
function card(slide, x, y, w, h, fill, name, line) {
  inBounds(name, x, y, w, h);
  slide.addShape(pres.shapes.ROUNDED_RECTANGLE, { x, y, w, h, rectRadius: 0.08, fill: { color: fill || PALE }, line: line ? { color: line, width: 1 } : { type: 'none' }, objectName: name });
}
function bar(slide, x, y, w, h, color, name) {
  slide.addShape(pres.shapes.RECTANGLE, { x, y, w, h, fill: { color }, line: { type: 'none' }, objectName: name });
}
function bullets(slide, items, o) {
  const name = o.name || 'bullets';
  inBounds(name, o.x, o.y, o.w, o.h);
  fits(name, items.join('\n'), o.w - 0.3, o.h, o.fontSize || 14, 1.5);
  slide.addText(items.map((t, i) => ({ text: t, options: { bullet: true, breakLine: i < items.length - 1 } })),
    { isTextBox: true, x: o.x, y: o.y, w: o.w, h: o.h, fontSize: o.fontSize || 14, color: o.color || C.text1, paraSpaceAfter: o.gap ?? 8, margin: 0, valign: 'top', objectName: name });
}
function stat(slide, x, y, w, h, value, label, color, size) {
  card(slide, x, y, w, h, PALE, `stat ${label}`);
  bar(slide, x, y + 0.12, 0.07, h - 0.24, color || HEX.accent1, `stat accent ${label}`);
  const vh = ((size || 30) * 1.2) / 72 + 0.1;
  text(slide, value, { x: x + 0.25, y: y + 0.1, w: w - 0.4, h: vh, fontSize: size || 30, bold: true, color: color || HEX.accent1, valign: 'middle', name: `stat value ${label}` });
  text(slide, label, { x: x + 0.25, y: y + 0.14 + vh, w: w - 0.4, h: h - vh - 0.22, fontSize: 12, name: `stat label ${label}` });
}
function head(slide, x, y, w, str, color) {
  text(slide, str, { x, y, w, h: 0.4, fontSize: 17, bold: true, color: color || HEX.accent1, name: `head ${str}` });
}
function content(title, notes) {
  const s = pres.addSlide({ masterName: 'CONTENT' });
  s.addText(title, { placeholder: 'title' });
  if (notes) s.addNotes(notes);
  return s;
}
const fmt = (n) => Number(n).toLocaleString('en-US');
const card$ = Object.fromEntries(D.dashboard.cards.map((c) => [c.label, c.value]));
const rep$ = Object.fromEntries(D.reports.map((r) => [r.id, r.totalRecords]));
const complianceRate = D.compliance.kpis.find((k) => k.label === 'Compliance rate').display;
const chartStyle = {
  showTitle: true, titleFontSize: 14, titleColor: HEX.dk2, titleFontFace: '+mj-lt',
  legendFontSize: 11, legendFontFace: '+mn-lt', legendColor: '374151',
  catAxisLabelColor: '6B7280', valAxisLabelColor: '6B7280', catAxisLabelFontSize: 10, valAxisLabelFontSize: 10,
  catAxisLabelFontFace: '+mn-lt', valAxisLabelFontFace: '+mn-lt',
  valGridLine: { color: 'E5E7EB', size: 0.75 }, catGridLine: { style: 'none' },
};

// ===================== 1. Hello everyone =====================
{
  const s = pres.addSlide({ masterName: 'DARK' });
  text(s, 'Hello everyone', { x: 0.9, y: 1.5, w: 8.2, h: 1.3, fontSize: 64, bold: true, color: 'FFFFFF', valign: 'bottom', name: 'greeting' });
  text(s, 'by Team Xander AI', { x: 0.9, y: 2.95, w: 8.2, h: 0.7, fontSize: 32, bold: true, color: 'C4B5FD', name: 'team' });
  bar(s, 0.9, 3.85, 1.4, 0.06, HEX.accent2, 'rule');
  text(s, 'Insight Reports', { x: 0.9, y: 4.15, w: 8.2, h: 0.55, fontSize: 26, bold: true, color: 'FFFFFF', name: 'product' });
  text(s, 'AI-powered insurance reporting with vendor risk analysis', { x: 0.9, y: 4.75, w: 8.2, h: 0.5, fontSize: 18, color: 'E0E7FF', name: 'subtitle' });
  const pills = [['5 reports', HEX.accent1], ['AI + voice search', HEX.accent2], ['Vendor risk', HEX.accent3]];
  pills.forEach(([t, col], i) => {
    const x = 9.3, y = 1.7 + i * 1.5;
    card(s, x, y, 3.4, 1.15, '2E2A6B', `pill ${t}`);
    bar(s, x, y + 0.15, 0.08, 0.85, col, `pill bar ${t}`);
    text(s, t, { x: x + 0.3, y: y + 0.2, w: 2.9, h: 0.75, fontSize: 22, bold: true, color: 'FFFFFF', valign: 'middle', name: `pill text ${t}` });
  });
  text(s, 'Hackathon presentation · December 2026', { x: 0.9, y: 6.6, w: 8, h: 0.35, fontSize: 13, color: 'A5B4FC', name: 'date' });
  s.addNotes('Hello everyone, we are Team Xander AI. Today we present Insight Reports: the legacy insurance reporting rebuilt as an interactive, AI-assisted dashboard, now with vendor risk analysis.');
}

// ===================== 2. Why =====================
{
  const s = content('Why we built it',
    'The legacy reports are the ODS Pro SSRS reports. The business rules are kept; the experience around them is rebuilt.');
  card(s, 0.6, 1.5, 5.9, 4.9, 'F1F5F9', 'legacy card');
  head(s, 0.9, 1.7, 5.3, 'Legacy: ODS Pro SSRS reports', '475569');
  bullets(s, [
    'One report at a time, opened and filtered page by page',
    'Reading the numbers means reading rows: no built-in charts to explore',
    'Questions have to be turned into report parameters by the user',
    'No quick view of which vendors carry the most risk',
    'No alerts: someone has to remember to look',
  ], { x: 0.9, y: 2.3, w: 5.3, h: 3.9, fontSize: 15, name: 'legacy list' });
  text(s, '→', { x: 6.6, y: 3.5, w: 0.7, h: 0.8, fontSize: 40, bold: true, color: HEX.accent1, align: 'center', name: 'arrow' });
  card(s, 7.4, 1.5, 5.33, 4.9, PALE, 'new card', 'C4B5FD');
  head(s, 7.7, 1.7, 4.8, 'Now: Insight Reports');
  bullets(s, [
    'Same business rules, one dashboard for all five reports',
    'KPIs and charts that click through to the exact records',
    'Ask in plain English or by voice',
    'Vendors classed High risk, Low risk or Risk-free',
    'Email alerts planned as the next step',
  ], { x: 7.7, y: 2.3, w: 4.8, h: 3.9, fontSize: 15, name: 'new list' });
  text(s, 'The legacy business rules are kept; what changes is how people reach the answer.', { x: 0.6, y: 6.5, w: 12.13, h: 0.4, fontSize: 14, color: MUTED, italic: true, name: 'why note' });
}

// ===================== 3. What we built =====================
{
  const s = content('What we built',
    'Figures are from the seeded demo dataset captured on the running application.');
  const tiles = [
    ['5', 'insurance reports with Overview, Data and AI Analysis tabs', HEX.accent1],
    [fmt(rep$['active-accounts']), 'insured accounts in the demo dataset', HEX.accent2],
    ['51', 'chart designs: 30 modern + 21 bar types', HEX.accent4],
    ['5', 'download formats: Excel, PDF, CSV, JSON, print', HEX.accent5],
  ];
  tiles.forEach(([v, l, col], i) => stat(s, 0.6 + i * 3.06, 1.5, 2.85, 1.75, v, l, col, 40));
  const feats = [
    ['Dashboard', 'KPI cards, 12-month trends, business-unit statistics with 3D columns, usage chart'],
    ['Reports', 'Insurance Default, Active Account, Compliance, Waived Deficiency, Vendor Risk'],
    ['AI', 'Plain-English search, voice search, AI analysis on every report'],
    ['Custom charts', 'Chart settings: pick a type, data source and measures for your own charts'],
    ['Data tools', 'Show, hide, reorder and resize columns; filters; sort; exports that match the screen'],
    ['Security', 'Hashed passwords, protected routes, lockout and rate limits'],
  ];
  feats.forEach(([h, b], i) => {
    const x = 0.6 + (i % 3) * 4.1, y = 3.6 + Math.floor(i / 3) * 1.65;
    card(s, x, y, 3.95, 1.5, 'FFFFFF', `feat ${h}`, 'E5E7EB');
    text(s, h, { x: x + 0.2, y: y + 0.12, w: 3.55, h: 0.36, fontSize: 16, bold: true, color: HEX.accent1, name: `feat ${h} head` });
    text(s, b, { x: x + 0.2, y: y + 0.52, w: 3.55, h: 0.92, fontSize: 12, name: `feat ${h} body` });
  });
}

// ===================== 4. Architecture =====================
{
  const s = content('Architecture',
    'The browser talks only to the ASP.NET Core API. The API owns sign-in, the report engine, analytics, AI and exports, and reads SQL Server through EF Core. Claude is optional.');
  const boxes = [
    ['Browser', 'Angular 21 web app', 'Dashboard · Reports · Charts · AI · Voice', HEX.accent1, 0.6],
    ['Server', 'ASP.NET Core 9 API', 'Sign-in · Report engine · Analytics · AI · Exports', HEX.accent5, 4.85],
    ['Data', 'SQL Server', 'Parameterised queries through EF Core 9', HEX.accent2, 9.1],
  ];
  boxes.forEach(([lab, title, body, col, x]) => {
    card(s, x, 1.7, 3.63, 2.7, PALE, `tier ${lab}`);
    bar(s, x, 1.7, 3.63, 0.1, col, `tier bar ${lab}`);
    text(s, lab, { x: x + 0.25, y: 2.0, w: 3.1, h: 0.3, fontSize: 12, color: MUTED, name: `tier label ${lab}` });
    text(s, title, { x: x + 0.25, y: 2.32, w: 3.2, h: 0.45, fontSize: 20, bold: true, color: HEX.dk2, name: `tier title ${lab}` });
    text(s, body, { x: x + 0.25, y: 2.95, w: 3.15, h: 1.2, fontSize: 14, name: `tier body ${lab}` });
  });
  [4.28, 8.53].forEach((x, i) => s.addShape(pres.shapes.LINE, { x, y: 3.05, w: 0.5, h: 0, line: { color: HEX.accent1, width: 3, endArrowType: 'triangle' }, objectName: `arrow ${i}` }));
  card(s, 4.85, 4.75, 3.63, 1.5, 'FEF3C7', 'claude');
  text(s, 'Anthropic Claude (optional)', { x: 5.05, y: 4.9, w: 3.3, h: 0.4, fontSize: 15, bold: true, color: '92400E', name: 'claude head' });
  text(s, 'Key stays on the server. Without a key a built-in parser answers.', { x: 5.05, y: 5.35, w: 3.3, h: 0.8, fontSize: 12, color: '92400E', name: 'claude body' });
  s.addShape(pres.shapes.LINE, { x: 6.66, y: 4.4, w: 0, h: 0.35, line: { color: HEX.accent4, width: 2.5, endArrowType: 'triangle', dashType: 'dash' }, objectName: 'arrow claude' });
  bullets(s, ['Layered backend: Domain, Application, Infrastructure, API', 'Self-contained package, hosted in IIS', 'Tests: xUnit on the API, Vitest and Playwright on the web app'],
    { x: 9.1, y: 4.75, w: 3.63, h: 1.8, fontSize: 12, gap: 4, name: 'arch bullets' });
}

// ===================== 5. Dashboard =====================
{
  const s = content('Dashboard: live KPIs and trends',
    'Every KPI card opens its report with the matching filter. Figures are live values from the demo dataset.');
  const tiles = [
    ['Insurance default records', HEX.accent3], ['Active accounts', HEX.accent2], ['Compliant vendors', HEX.accent2], ['Non-compliant vendors', HEX.accent3], ['Waived deficiencies', HEX.accent5],
  ];
  tiles.forEach(([l, col], i) => stat(s, 0.6 + i * 2.46, 1.35, 2.3, 1.3, fmt(card$[l]), l, col, 28));
  const labels = D.dashboard.trendLabels;
  const series = D.dashboard.monthlyTrends.filter((t) => t.format === 'number').map((t) => ({ name: t.name, labels, values: t.values }));
  inBounds('trend chart', 0.6, 2.9, 7.6, 3.95);
  s.addChart(pres.charts.LINE, series, {
    x: 0.6, y: 2.9, w: 7.6, h: 3.95, objectName: 'Monthly trends chart', ...chartStyle, title: 'Monthly activity, last 12 months',
    chartColors: [HEX.accent3, HEX.accent1, HEX.accent2], lineSize: 2.5, lineDataSymbol: 'circle', lineDataSymbolSize: 6, showLegend: true, legendPos: 'b',
  });
  const donut = D.compliance.charts.find((c) => c.title === 'Compliance distribution');
  inBounds('donut', 8.5, 2.9, 4.23, 3.95);
  s.addChart(pres.charts.DOUGHNUT, [{ name: 'Vendors', labels: donut.points.map((p) => p.label), values: donut.points.map((p) => p.values[0]) }], {
    x: 8.5, y: 2.9, w: 4.23, h: 3.95, objectName: 'Compliance donut', ...chartStyle, title: `Compliance distribution (${complianceRate})`,
    chartColors: [HEX.accent2, HEX.accent3], holeSize: 55, showValue: true, showPercent: false, dataLabelColor: 'FFFFFF', dataLabelFontSize: 12, showLegend: true, legendPos: 'b',
  });
}

// ===================== 6. Charts =====================
{
  const s = content('51 chart designs and custom charts',
    'Every modern and bar chart type is drawn in its own shape on the dashboard and in Chart settings, with data and measures.');
  card(s, 0.6, 1.5, 5.95, 2.35, PALE, 'modern card');
  head(s, 0.85, 1.65, 5.5, '30 modern chart types');
  text(s, 'Radial gauge · Treemap · Sankey · Sunburst · Funnel · Waterfall · Heatmap · Bubble · and more, each in its own shape.', { x: 0.85, y: 2.15, w: 5.45, h: 1.55, fontSize: 14, name: 'modern text' });
  card(s, 6.78, 1.5, 5.95, 2.35, PALE, 'bar card');
  head(s, 7.03, 1.65, 5.5, '21 bar chart types');
  text(s, 'Vertical column · Horizontal bar · Grouped · Stacked · 100% stacked · Lollipop · Diverging · Floating range · 3D column · and more.', { x: 7.03, y: 2.15, w: 5.45, h: 1.55, fontSize: 14, name: 'bar text' });
  head(s, 0.6, 4.1, 6, 'Build your own in Chart settings', HEX.dk2);
  const steps = ['Pick a chart type', 'Choose a data source: trend, business unit, usage or vendor risk', 'Select the measures to plot', 'It appears on the dashboard, and clicks open the matching records'];
  steps.forEach((t, i) => {
    const x = 0.6 + i * 3.06;
    card(s, x, 4.6, 2.9, 1.7, 'FFFFFF', `step ${i + 1}`, 'E5E7EB');
    s.addShape(pres.shapes.OVAL, { x: x + 0.2, y: 4.8, w: 0.5, h: 0.5, fill: { color: i % 2 ? HEX.accent2 : HEX.accent1 }, line: { type: 'none' }, objectName: `badge ${i + 1}` });
    s.addText(String(i + 1), { isTextBox: true, x: x + 0.2, y: 4.8, w: 0.5, h: 0.5, align: 'center', valign: 'middle', fontSize: 16, bold: true, color: 'FFFFFF', margin: 0 });
    text(s, t, { x: x + 0.2, y: 5.4, w: 2.5, h: 0.85, fontSize: 12, name: `step text ${i + 1}` });
  });
  text(s, 'Business unit statistics use glossy 3D columns that replay every 3 seconds.', { x: 0.6, y: 6.5, w: 12.13, h: 0.4, fontSize: 13, color: MUTED, italic: true, name: 'chart note' });
}

// ===================== 7. Five reports =====================
{
  const s = content('Five reports, one place',
    'Record counts are from the demo dataset. The vendor risk report classifies insured vendors into High, Low and Risk-free.');
  const hdr = (t) => ({ text: t, options: { bold: true, color: 'FFFFFF', fill: { color: HEX.dk2 } } });
  const rows = [
    [hdr('Report'), hdr('What it shows'), hdr('Demo records')],
    ['Insurance Default', 'Insureds in default past their notice period, with each outstanding deficiency and waiver status', fmt(rep$['insurance-default'])],
    ['Active Account', 'Insured vendor accounts with status, customer, business unit, producer and compliance', fmt(rep$['active-accounts'])],
    ['Compliance', 'Active vendors: outstanding and waived deficiencies, certificate expirations, risk', fmt(rep$['compliance'])],
    ['Waived Deficiency', 'Waivers with vendor, period, reason code, authoriser and remarks', fmt(rep$['waived-deficiencies'])],
    ['Vendor Risk (new)', 'Every vendor classed High risk, Low risk or Risk-free, by business unit and class', 'live'],
  ];
  inBounds('reports table', 0.6, 1.5, 12.13, 4.6);
  s.addTable(rows, { x: 0.6, y: 1.5, w: 12.13, colW: [2.6, 7.93, 1.6], fontSize: 14, color: HEX.dk1, valign: 'middle',
    border: { type: 'solid', pt: 0.75, color: 'E5E7EB' }, rowH: [0.5, 0.8, 0.8, 0.8, 0.8, 0.8], margin: 0.1, objectName: 'reports table' });
  text(s, 'Every report has Overview, Data and AI Analysis tabs. KPI cards and chart points are clickable filters.', { x: 0.6, y: 6.3, w: 12.13, h: 0.5, fontSize: 14, color: HEX.dk2, name: 'reports note' });
}

// ===================== 8. Vendor risk =====================
{
  const s = content('Vendor risk analysis: who is high, low, or risk-free',
    'Rules are in the code (ReportCatalog.BuildVendorRisk). High: risk class High or Elevated, or a Major deficiency that is not waived. Risk-free: risk class Low and no outstanding deficiency. Low: everyone else.');
  const cols = [
    ['High risk', HEX.accent3, 'FFE4E6', ['Risk class High or Elevated', 'or a Major deficiency that is not waived'], 'Act first: review, follow up, escalate'],
    ['Low risk', HEX.accent4, 'FEF3C7', ['Not high risk', 'and not risk-free: minor or waived items remain'], 'Monitor: watch expiries and waivers'],
    ['Risk-free', HEX.accent2, 'CCFBF1', ['Risk class Low', 'and no outstanding deficiency'], 'Maintain: nothing to chase'],
  ];
  cols.forEach(([t, col, fill, rules, act], i) => {
    const x = 0.6 + i * 4.12;
    card(s, x, 1.5, 3.9, 3.55, fill, `risk ${t}`);
    bar(s, x, 1.5, 3.9, 0.12, col, `risk bar ${t}`);
    text(s, t, { x: x + 0.25, y: 1.8, w: 3.4, h: 0.55, fontSize: 26, bold: true, color: col, name: `risk title ${t}` });
    bullets(s, rules, { x: x + 0.25, y: 2.5, w: 3.4, h: 1.5, fontSize: 14, name: `risk rules ${t}` });
    text(s, act, { x: x + 0.25, y: 4.2, w: 3.4, h: 0.7, fontSize: 14, bold: true, color: HEX.dk2, name: `risk act ${t}` });
  });
  bullets(s, [
    'Dashboard section: counts per type, donut and per business unit stacked bar',
    'Click a slice or bar to open the vendors; ask AI "Which vendors are high risk?"',
    'A sixth KPI card shows high-risk vendors with the low-risk and risk-free counts',
  ], { x: 0.6, y: 5.3, w: 12.13, h: 1.5, fontSize: 14, name: 'risk points' });
}

// ===================== 9. AI risk =====================
{
  const s = content('AI for risk questions',
    'The AI never writes SQL. It produces a structured query that the server validates before running it. Demo mode uses a built-in parser; Claude is used when an API key is configured.');
  const steps = [
    ['Ask', '"Show high risk vendors"'],
    ['Understand', 'AI maps it to the Vendor Risk report with riskType = High'],
    ['Validate', 'Server accepts only known reports, columns and operators'],
    ['Answer', 'Records, charts, AI analysis with risk indicators'],
  ];
  steps.forEach(([h, b], i) => {
    const x = 0.6 + i * 3.1;
    card(s, x, 1.6, 2.85, 2.2, PALE, `ai step ${h}`);
    bar(s, x, 1.6, 2.85, 0.1, i % 2 ? HEX.accent2 : HEX.accent1, `ai bar ${h}`);
    text(s, `${i + 1}. ${h}`, { x: x + 0.2, y: 1.85, w: 2.45, h: 0.4, fontSize: 17, bold: true, color: HEX.dk2, name: `ai head ${h}` });
    text(s, b, { x: x + 0.2, y: 2.35, w: 2.45, h: 1.35, fontSize: 13, name: `ai body ${h}` });
    if (i < 3) s.addShape(pres.shapes.LINE, { x: x + 2.88, y: 2.7, w: 0.2, h: 0, line: { color: HEX.accent1, width: 2.5, endArrowType: 'triangle' }, objectName: `ai arrow ${i}` });
  });
  head(s, 0.6, 4.1, 6, 'Questions you can ask', HEX.dk2);
  ['Show high risk vendors', 'Show low risk vendors', 'Show risk-free vendors', 'Analyze vendor risk'].forEach((q, i) => {
    const x = 0.6 + (i % 2) * 6.15, y = 4.65 + Math.floor(i / 2) * 0.85;
    card(s, x, y, 5.98, 0.7, 'FFFFFF', `q ${q}`, 'C4B5FD');
    text(s, `"${q}"`, { x: x + 0.25, y: y + 0.12, w: 5.5, h: 0.45, fontSize: 16, color: HEX.accent1, bold: true, valign: 'middle', name: `q text ${q}` });
  });
  text(s, 'AI analysis adds a high-risk finding plus low-risk and risk-free observations to the report.', { x: 0.6, y: 6.45, w: 12.13, h: 0.4, fontSize: 13, color: MUTED, italic: true, name: 'ai note' });
}

// ===================== 10. Voice and assistant =====================
{
  const s = content('AI assistant and voice search',
    'Voice recognition runs in the browser (Edge or Chrome); only the recognised text is sent to the server. The demo ran in demo mode because no Anthropic key is configured on that server.');
  card(s, 0.6, 1.5, 5.95, 4.2, PALE, 'assistant card');
  head(s, 0.85, 1.7, 5.4, 'Ask AI');
  bullets(s, ['Type a question in the top bar or the assistant page', 'Follow-ups refine the current view ("only the ones in Construction")', 'Compare business units, or summarise the open report', 'Answers come only from validated database queries'],
    { x: 0.85, y: 2.3, w: 5.45, h: 3.2, fontSize: 14, name: 'assistant list' });
  card(s, 6.78, 1.5, 5.95, 4.2, PALE, 'voice card');
  head(s, 7.03, 1.7, 5.4, 'Voice search', HEX.accent2);
  bullets(s, ['Tap the microphone and speak', 'Recognition happens in the browser; audio never reaches the server', 'Edit the recognised text before searching', 'Same validated path as typed questions'],
    { x: 7.03, y: 2.3, w: 5.45, h: 3.2, fontSize: 14, name: 'voice list' });
  card(s, 0.6, 5.95, 12.13, 0.85, 'FEF3C7', 'demo mode note');
  text(s, 'Honest note: without an Anthropic API key the built-in demo parser reads requests. Adding the key switches on live Claude answers.', { x: 0.85, y: 6.1, w: 11.6, h: 0.55, fontSize: 13, color: '92400E', valign: 'middle', name: 'demo note text' });
}

// ===================== 11. Data tools and security =====================
{
  const s = content('Data tools, exports and security',
    'Column layouts are saved per user. Exports follow the current filters, sort, column order and widths. Authentication is real and tested against the API.');
  card(s, 0.6, 1.5, 5.95, 5.2, PALE, 'data card');
  head(s, 0.85, 1.7, 5.4, 'Data tools and exports');
  bullets(s, ['Show, hide, reorder and resize columns; saved per user', 'Quick and advanced filters, multi-column sort, paging', 'Excel, PDF, CSV, JSON and print', 'Two kinds of download: report data, and report analytics (KPIs, charts, AI observations)', 'Every download is recorded in Report History'],
    { x: 0.85, y: 2.3, w: 5.45, h: 4.2, fontSize: 14, name: 'data list' });
  card(s, 6.78, 1.5, 5.95, 5.2, PALE, 'security card');
  head(s, 7.03, 1.7, 5.4, 'Security', HEX.accent3);
  bullets(s, ['Hashed passwords (PBKDF2 with per-user salt)', 'Encrypted HttpOnly session cookie, 8-hour sliding expiry', 'Lockout after 5 failed attempts, plus sign-in rate limit', 'Every API endpoint needs a session; routes are guarded', 'AI output is validated; the API key never reaches the browser'],
    { x: 7.03, y: 2.3, w: 5.45, h: 4.2, fontSize: 14, name: 'security list' });
}

// ===================== 12. Legacy vs new =====================
{
  const s = content('Legacy reports vs Insight Reports',
    'The comparison describes what each approach offers. Time and effort savings are not quoted because they have not been measured; the pilot will measure them.');
  const hdr = (t, col) => ({ text: t, options: { bold: true, color: 'FFFFFF', fill: { color: col } } });
  const rows = [
    [hdr('Area', HEX.dk2), hdr('Legacy (ODS Pro SSRS)', '64748B'), hdr('Insight Reports', HEX.accent1)],
    ['Finding an answer', 'Pick a report, set parameters, read rows', 'Ask in plain English or by voice'],
    ['Exploring numbers', 'Table-focused', 'KPIs and charts that drill into the records'],
    ['Vendor risk', 'No ready view of high, low and risk-free vendors', 'Dedicated report, dashboard section and AI questions'],
    ['Analysis', 'Done by the reader', 'AI analysis with findings and recommendations'],
    ['Layout', 'Fixed per report', 'Columns, filters and sort saved per user'],
    ['Exports', 'Report output', 'Excel, PDF, CSV, JSON, print, with or without analytics'],
    ['Alerts', 'Someone has to remember to look', 'Email notifications planned'],
  ];
  inBounds('compare table', 0.6, 1.4, 12.13, 5.3);
  s.addTable(rows, { x: 0.6, y: 1.4, w: 12.13, colW: [2.4, 4.9, 4.83], fontSize: 13, color: HEX.dk1, valign: 'middle',
    border: { type: 'solid', pt: 0.75, color: 'E5E7EB' }, rowH: [0.5, 0.68, 0.68, 0.68, 0.68, 0.68, 0.68, 0.68], margin: 0.1, objectName: 'compare table' });
}

// ===================== 13. Benefits =====================
{
  const s = content('Benefits for the organization',
    'Benefits are qualitative and tied to features that exist. We will measure time saved during the pilot instead of guessing it now.');
  const items = [
    ['Faster answers', 'Plain-English and voice search replace report-by-report navigation.', HEX.accent1],
    ['Earlier risk visibility', 'High-risk vendors are one click away, by business unit.', HEX.accent3],
    ['Numbers you can trust', 'Existing business rules; every figure traces to database rows.', HEX.accent2],
    ['Ready to share', 'Excel, PDF and CSV exports match what is on screen.', HEX.accent5],
    ['One place', 'Five reports, charts and AI with consistent filters.', HEX.accent4],
    ['Secure by design', 'Protected routes, validated AI queries, hashed passwords.', HEX.accent6],
  ];
  items.forEach(([h, b, col], i) => {
    const x = 0.6 + (i % 3) * 4.1, y = 1.5 + Math.floor(i / 3) * 2.6;
    card(s, x, y, 3.95, 2.4, PALE, `benefit ${h}`);
    bar(s, x, y, 3.95, 0.1, col, `benefit bar ${h}`);
    text(s, h, { x: x + 0.25, y: y + 0.3, w: 3.45, h: 0.45, fontSize: 19, bold: true, color: HEX.dk2, name: `benefit head ${h}` });
    text(s, b, { x: x + 0.25, y: y + 0.9, w: 3.45, h: 1.35, fontSize: 14, name: `benefit body ${h}` });
  });
}

// ===================== 14. Email notifications =====================
{
  const s = content('Email notifications: next feature, can start soon',
    'Email notification is NOT in the current build. This slide is the plan. The data for every trigger already exists in the reports.');
  card(s, 0.6, 1.4, 12.13, 0.6, 'FEF3C7', 'status');
  text(s, 'Status: planned, not built yet. All trigger data is already available in the reports.', { x: 0.85, y: 1.5, w: 11.6, h: 0.4, fontSize: 15, bold: true, color: '92400E', valign: 'middle', name: 'status text' });
  head(s, 0.6, 2.25, 6, 'Proposed alerts', HEX.dk2);
  bullets(s, ['Insurance certificates expiring within 30 days', 'Waivers expiring within 30 days', 'Accounts in default for 90+ days', 'Vendors that become high risk', 'Weekly summary of KPIs and risk counts'],
    { x: 0.6, y: 2.75, w: 5.9, h: 2.6, fontSize: 14, name: 'alert list' });
  head(s, 6.9, 2.25, 6, 'How it would work', HEX.dk2);
  const flow = ['Scheduled job checks the rules', 'Builds the email from a template', 'Sends through the company mail server', 'Logs every send; links back to the filtered report'];
  flow.forEach((t, i) => {
    const y = 2.75 + i * 0.78;
    s.addShape(pres.shapes.OVAL, { x: 6.9, y, w: 0.5, h: 0.5, fill: { color: i % 2 ? HEX.accent2 : HEX.accent1 }, line: { type: 'none' }, objectName: `flow badge ${i + 1}` });
    s.addText(String(i + 1), { isTextBox: true, x: 6.9, y, w: 0.5, h: 0.5, align: 'center', valign: 'middle', fontSize: 15, bold: true, color: 'FFFFFF', margin: 0 });
    text(s, t, { x: 7.6, y: y + 0.05, w: 5.1, h: 0.5, fontSize: 14, valign: 'middle', name: `flow text ${i + 1}` });
  });
  card(s, 0.6, 5.65, 12.13, 1.1, PALE, 'controls');
  text(s, 'Controls: each user chooses which alerts to receive and can opt out; recipients are limited to what they may already see; a send log supports audit.',
    { x: 0.85, y: 5.8, w: 11.6, h: 0.8, fontSize: 14, color: HEX.dk2, valign: 'middle', name: 'controls text' });
}

// ===================== 15. Plan =====================
{
  const s = content('Rollout plan',
    'Durations are a proposal to agree with the organization, not a commitment made on measured data.');
  const phases = [
    ['Phase 1', 'Pilot', 'Weeks 1-2 (proposed)', HEX.accent1, ['Set up the Claude key for live AI answers', 'Real users test the five reports', 'Check the risk rules against legacy results']],
    ['Phase 2', 'Email notifications', 'Weeks 3-6 (proposed)', HEX.accent2, ['Build alerts, templates and preferences', 'Connect the company mail server', 'Test with a small group']],
    ['Phase 3', 'Organization rollout', 'Weeks 7-8 (proposed)', HEX.accent4, ['Training and a short user guide', 'Go live for all users', 'Collect feedback and measure time saved']],
  ];
  phases.forEach(([ph, t, when, col, items], i) => {
    const x = 0.6 + i * 4.12;
    card(s, x, 1.5, 3.9, 4.6, PALE, `phase ${ph}`);
    bar(s, x, 1.5, 3.9, 0.55, col, `phase bar ${ph}`);
    text(s, ph, { x: x + 0.25, y: 1.58, w: 3.4, h: 0.4, fontSize: 18, bold: true, color: 'FFFFFF', valign: 'middle', name: `phase name ${ph}` });
    text(s, t, { x: x + 0.25, y: 2.25, w: 3.4, h: 0.45, fontSize: 20, bold: true, color: HEX.dk2, name: `phase title ${ph}` });
    text(s, when, { x: x + 0.25, y: 2.75, w: 3.4, h: 0.3, fontSize: 12, color: MUTED, name: `phase when ${ph}` });
    bullets(s, items, { x: x + 0.25, y: 3.25, w: 3.4, h: 2.7, fontSize: 13, name: `phase list ${ph}` });
  });
  text(s, 'Ask of the organization: approve the pilot, name pilot users, and provide the mail server details for Phase 2.', { x: 0.6, y: 6.3, w: 12.13, h: 0.5, fontSize: 15, bold: true, color: HEX.accent1, name: 'ask' });
}

// ===================== 16. Thank you =====================
{
  const s = pres.addSlide({ masterName: 'DARK' });
  text(s, 'Thank you', { x: 0.9, y: 2.2, w: 11.5, h: 1.6, fontSize: 72, bold: true, color: 'FFFFFF', valign: 'bottom', name: 'thanks' });
  bar(s, 0.9, 4.0, 1.4, 0.06, HEX.accent2, 'rule');
  text(s, 'Team Xander AI', { x: 0.9, y: 4.3, w: 11.5, h: 0.6, fontSize: 28, bold: true, color: 'C4B5FD', name: 'team' });
  text(s, 'Questions are welcome', { x: 0.9, y: 5.0, w: 11.5, h: 0.5, fontSize: 18, color: 'E0E7FF', name: 'questions' });
  s.addNotes('Thank you, everyone. We are happy to take questions and to start the pilot and the email notification work.');
}

(async () => {
  if (problems.length) { console.log('LAYOUT PROBLEMS:\n' + problems.join('\n')); process.exitCode = 1; return; }
  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log('written', OUT);
})();
