import '@fontsource-variable/inter';
import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import './style.css';

import { CityView, type HoverInfo } from './city';
import { computeModes } from './lib/buffers';
import { GitHubError, blobUrl, fetchRepoTree, parseRepoInput, treeUrl, type RepoTreeResult } from './lib/github';
import { getRecent, getToken, pushRecent, setToken } from './lib/storage';
import { formatBytes, languageTotals, largestFiles, parseTree, type ParsedTree } from './lib/tree';
import { layoutCity, type CityLayout } from './lib/treemap';
import sample from './fixtures/sample.json';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const nf = new Intl.NumberFormat('en-US');

interface Current {
  owner: string;
  repo: string;
  branch: string;
  isSample: boolean;
  parsed: ParsedTree;
  layout: CityLayout;
  description?: string | null;
  stars?: number;
}

const city = new CityView($('stage'));
let current: Current | null = null;
let hiddenLangs = new Set<string>();
let inflight: AbortController | null = null;
let modes: Float32Array = new Float32Array(0);

// ---------------------------------------------------------------- rendering a repo

function show(res: RepoTreeResult, isSample: boolean) {
  const parsed = parseTree(res.raw);
  const layout = layoutCity(parsed.root);
  current = { owner: res.owner, repo: res.repo, branch: res.branch, isSample, parsed, layout, description: res.description, stars: res.stars };
  hiddenLangs = new Set();
  ($('find-input') as HTMLInputElement).value = '';
  city.build(layout);
  modes = new Float32Array(layout.buildings.length);
  renderCard();
  renderLegend();
  renderTop10();
  buildLabels();
  applyModes();
  document.title = isSample ? 'Repo Metropolis — fly through any GitHub repo as a 3D city' : `${res.owner}/${res.repo} · Repo Metropolis`;
}

function renderCard() {
  if (!current) return;
  const c = current;
  $('repo-eyebrow').textContent = c.isSample ? `Sample city · snapshot of ${c.branch}` : `Branch · ${c.branch}`;
  $('repo-title').innerHTML = `<a href="https://github.com/${esc(c.owner)}/${esc(c.repo)}" target="_blank" rel="noopener"><span class="owner">${esc(c.owner)}/</span>${esc(c.repo)}</a>`;
  $('repo-desc').textContent = c.description ?? (c.isSample ? 'Type any public repo above to build its city.' : '');
  const p = c.parsed;
  $('stats').innerHTML = `
    <div class="stat"><b>${nf.format(p.files.length)}</b><span>files</span></div>
    <div class="stat"><b>${nf.format(p.dirCount)}</b><span>folders</span></div>
    <div class="stat"><b>${formatBytes(p.totalSize)}</b><span>size</span></div>
    ${c.stars != null ? `<div class="stat wide"><span>stars</span><b>★ ${nf.format(c.stars)}</b></div>` : ''}`;
  const warn: string[] = [];
  if (p.truncated) warn.push('GitHub truncated this tree (over 100k entries or 7 MB), so some folders are missing.');
  if (p.capped) warn.push(`Showing the first ${nf.format(p.files.length)} files; ${nf.format(p.skipped)} more were skipped to keep things smooth.`);
  $('repo-warn').hidden = !warn.length;
  $('repo-warn').textContent = warn.join(' ');
}

function renderLegend() {
  if (!current) return;
  const totals = languageTotals(current.parsed.files);
  const sum = Math.max(1, current.parsed.totalSize);
  const ul = $('legend');
  ul.innerHTML = '';
  for (const t of totals) {
    const li = document.createElement('li');
    const pct = (t.bytes / sum) * 100;
    li.title = `${t.lang.name}: ${nf.format(t.count)} files, ${formatBytes(t.bytes)} — click to toggle, double-click to solo`;
    li.innerHTML = `<span class="sw" style="color:${t.lang.color};border-color:${t.lang.color};background:${t.lang.color}"></span>
      <span class="nm">${esc(t.lang.name)} <span class="muted" style="font-weight:400;font-size:11px">${nf.format(t.count)}</span></span>
      <span class="pc">${pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)}%</span>
      <span class="bar" style="background:${t.lang.color};width:calc((100% - 37px) * ${Math.max(0.01, pct / 100)})"></span>`;
    li.classList.toggle('off', hiddenLangs.has(t.lang.name));
    let clickTimer = 0;
    li.addEventListener('click', () => {
      window.clearTimeout(clickTimer);
      clickTimer = window.setTimeout(() => {
        if (hiddenLangs.has(t.lang.name)) hiddenLangs.delete(t.lang.name);
        else hiddenLangs.add(t.lang.name);
        renderLegend();
        applyModes();
      }, 180);
    });
    li.addEventListener('dblclick', () => {
      window.clearTimeout(clickTimer);
      const solo = hiddenLangs.size === totals.length - 1 && !hiddenLangs.has(t.lang.name);
      hiddenLangs = solo ? new Set() : new Set(totals.map((x) => x.lang.name).filter((n) => n !== t.lang.name));
      renderLegend();
      applyModes();
    });
    ul.appendChild(li);
  }
  $('lang-reset').hidden = hiddenLangs.size === 0;
}

function renderTop10() {
  if (!current) return;
  const ol = $('top10');
  ol.innerHTML = '';
  const idxOf = new Map(current.layout.buildings.map((b, i) => [b.file, i]));
  for (const f of largestFiles(current.parsed.files, 10)) {
    const i = idxOf.get(f) ?? -1;
    const li = document.createElement('li');
    const dir = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/') + 1) : './';
    li.innerHTML = `<span class="fn"><b>${esc(f.name)}</b><small>‎${esc(dir)}‎</small></span>
      <span class="sz"><i class="dot" style="background:${f.lang.color}"></i>${formatBytes(f.size)}</span>`;
    li.title = f.path;
    li.addEventListener('click', () => {
      ol.querySelectorAll('li.active').forEach((x) => x.classList.remove('active'));
      li.classList.add('active');
      city.flyToBuilding(i);
    });
    li.addEventListener('mouseenter', () => city.setExternalHover(i));
    li.addEventListener('mouseleave', () => city.setExternalHover(-1));
    ol.appendChild(li);
  }
}

function applyModes() {
  if (!current) return;
  const q = ($('find-input') as HTMLInputElement).value.trim();
  modes = computeModes(current.layout.buildings, q, hiddenLangs, modes);
  city.setModes(modes);
  let hits = 0;
  if (q) for (const m of modes) if (m === 1) hits++;
  $('find-count').textContent = q ? `${nf.format(hits)} match${hits === 1 ? '' : 'es'}` : '';
}

// ---------------------------------------------------------------- district labels

let labels: Array<{ el: HTMLDivElement; x: number; y: number; z: number; size: number }> = [];
function buildLabels() {
  const host = $('labels');
  host.innerHTML = '';
  labels = [];
  if (!current) return;
  const top = current.layout.districts
    .filter((d) => d.depth === 1)
    .sort((a, b) => b.w * b.d - a.w * a.d)
    .slice(0, 14);
  for (const d of top) {
    const el = document.createElement('div');
    el.textContent = d.dir.name;
    host.appendChild(el);
    labels.push({ el, x: d.x, y: d.y0 + d.h + 2, z: d.z - d.d / 2 + 4, size: Math.max(d.w, d.d) });
  }
}

city.onFrame = () => {
  for (const l of labels) {
    const p = city.project(l.x, l.y, l.z);
    if (!p) {
      l.el.style.opacity = '0';
      continue;
    }
    // fade by distance relative to district size, and while the city is still rising
    const vis = Math.min(1, Math.max(0, (l.size * 3.2) / p.dist - 0.25)) * (city.rising ? 0 : 1);
    l.el.style.opacity = vis.toFixed(2);
    l.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`;
  }
};

// ---------------------------------------------------------------- hover + click

const tip = $('tooltip');
city.onHover = (h: HoverInfo, x: number, y: number) => {
  if (!h || !current) {
    tip.hidden = true;
    return;
  }
  if (h.kind === 'building') {
    const f = h.building.file;
    const slash = f.path.lastIndexOf('/');
    tip.innerHTML = `<div class="path"><span class="dir">${esc(f.path.slice(0, slash + 1))}</span>${esc(f.name)}</div>
      <div class="meta"><span class="chip"><i style="background:${f.lang.color}"></i>${esc(f.lang.name)}</span><b>${formatBytes(f.size)}</b><span>${nf.format(f.size)} bytes</span></div>
      <div class="cta">click to open on GitHub ↗</div>`;
  } else {
    const d = h.district.dir;
    tip.innerHTML = `<div class="path"><span class="dir">folder </span>${esc(d.path || '/')}/</div>
      <div class="meta"><b>${nf.format(d.fileCount)}</b> files <b>${formatBytes(d.size)}</b></div>
      <div class="cta">click to zoom in</div>`;
  }
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  const left = Math.min(x, window.innerWidth - r.width - 24);
  const top = y + r.height + 30 > window.innerHeight ? y - r.height - 24 : y;
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
};

city.onClick = (h: HoverInfo) => {
  if (!h || !current) return;
  if (h.kind === 'building') {
    window.open(blobUrl(current.owner, current.repo, current.branch, h.building.file.path), '_blank', 'noopener');
  } else {
    city.flyToDistrict(h.index);
  }
};

// ---------------------------------------------------------------- loading repos

function toast(title: string, msg: string) {
  const t = $('toast');
  t.innerHTML = `<div><b>${esc(title)}</b>${esc(msg)}</div><button aria-label="Dismiss">×</button>`;
  t.hidden = false;
  t.querySelector('button')!.addEventListener('click', () => (t.hidden = true));
  window.clearTimeout((toast as unknown as { timer: number }).timer);
  (toast as unknown as { timer: number }).timer = window.setTimeout(() => (t.hidden = true), 9000);
}

const TITLES: Record<string, string> = {
  'not-found': 'Repository not found',
  'rate-limit': 'Rate limit reached',
  unauthorized: 'Token rejected',
  empty: 'Nothing to build',
  network: 'Network error',
  'bad-input': 'Not a repo name',
  unknown: 'GitHub error',
};

async function loadRepo(input: string) {
  const ref = parseRepoInput(input);
  if (!ref) {
    toast(TITLES['bad-input'], 'Type it as owner/repo — for example facebook/react.');
    return;
  }
  inflight?.abort();
  const ctrl = new AbortController();
  inflight = ctrl;
  $('repo-form').classList.add('busy');
  $('loading').hidden = false;
  $('loading-title').textContent = `Surveying ${ref.owner}/${ref.repo}…`;
  $('loading-sub').textContent = 'GET api.github.com/repos → git/trees?recursive=1';
  $('toast').hidden = true;
  try {
    const res = await fetchRepoTree(ref, { token: getToken() || undefined, signal: ctrl.signal });
    if (ctrl.signal.aborted) return;
    $('loading-sub').textContent = `laying out ${nf.format(res.raw.tree.length)} entries…`;
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    show(res, false);
    const name = `${res.owner}/${res.repo}`;
    history.replaceState(null, '', `#${name}`);
    ($('repo-input') as HTMLInputElement).value = name;
    renderRecent(pushRecent(name));
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') return;
    if (e instanceof GitHubError) toast(TITLES[e.kind] ?? 'Error', e.message);
    else {
      toast('Something went wrong', (e as Error)?.message ?? String(e));
      console.error(e);
    }
  } finally {
    if (inflight === ctrl) {
      inflight = null;
      $('loading').hidden = true;
      $('repo-form').classList.remove('busy');
    }
  }
}

function renderRecent(list = getRecent()) {
  const box = $('recent');
  box.innerHTML = '';
  const suggestions = list.length ? list : ['facebook/react', 'vuejs/core', 'rust-lang/rust', 'torvalds/linux'];
  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = list.length ? 'recent' : 'try';
  box.appendChild(label);
  for (const r of suggestions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = r;
    b.addEventListener('click', () => {
      ($('repo-input') as HTMLInputElement).value = r;
      void loadRepo(r);
    });
    box.appendChild(b);
  }
}

function showSample() {
  show(
    { owner: sample.owner, repo: sample.repo, branch: sample.branch, raw: sample, description: `A bundled snapshot (${sample.fetchedAt}) so the city is never empty. Type any repo above.` },
    true,
  );
}

// ---------------------------------------------------------------- wiring

$('repo-form').addEventListener('submit', (e) => {
  e.preventDefault();
  void loadRepo(($('repo-input') as HTMLInputElement).value);
});

const find = $('find-input') as HTMLInputElement;
find.addEventListener('input', applyModes);
find.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    find.value = '';
    applyModes();
    find.blur();
  }
});
$('lang-reset').addEventListener('click', () => {
  hiddenLangs = new Set();
  renderLegend();
  applyModes();
});
$('home-btn').addEventListener('click', () => city.home());

const settings = $('settings');
const tokenInput = $('token-input') as HTMLInputElement;
const syncTokenBtn = () => $('settings-btn').classList.toggle('on', !!getToken());
$('settings-btn').addEventListener('click', () => {
  settings.hidden = !settings.hidden;
  if (!settings.hidden) {
    tokenInput.value = getToken();
    tokenInput.focus();
  }
});
$('token-save').addEventListener('click', () => {
  setToken(tokenInput.value.trim());
  settings.hidden = true;
  syncTokenBtn();
});
$('token-clear').addEventListener('click', () => {
  setToken('');
  tokenInput.value = '';
  settings.hidden = true;
  syncTokenBtn();
});
tokenInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('token-save').click();
});
document.addEventListener('pointerdown', (e) => {
  if (!settings.hidden && !(e.target as Element).closest('.top-actions')) settings.hidden = true;
});

document.addEventListener('keydown', (e) => {
  const typing = (e.target as Element)?.closest?.('input');
  if (typing) return;
  if (e.key === '/') {
    e.preventDefault();
    find.focus();
  } else if (e.key.toLowerCase() === 'h') {
    city.home();
  }
});

window.addEventListener('hashchange', () => {
  const ref = parseRepoInput(location.hash);
  if (ref && (!current || `${current.owner}/${current.repo}`.toLowerCase() !== `${ref.owner}/${ref.repo}`.toLowerCase())) {
    ($('repo-input') as HTMLInputElement).value = `${ref.owner}/${ref.repo}`;
    void loadRepo(location.hash);
  }
});

// boot: sample city immediately (never an empty state), then the hash repo if any
syncTokenBtn();
renderRecent();
showSample();
const initial = parseRepoInput(location.hash);
if (initial) {
  ($('repo-input') as HTMLInputElement).value = `${initial.owner}/${initial.repo}`;
  void loadRepo(location.hash);
}

// expose for debugging / smoke tests
(window as unknown as { __metropolis: unknown }).__metropolis = { city, get current() { return current; }, treeUrl };
