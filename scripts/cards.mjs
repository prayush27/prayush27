// Draws one card per project from live GitHub data: every ball is a real commit, the newest is red.
// Writes cards/<repo>-<theme>-<layout>.svg. Run: GITHUB_TOKEN=... node scripts/cards.mjs
import { readFile, writeFile, mkdir } from "node:fs/promises";

const OWNER = "prayush27";
const THEMES = {
  light: { bg: "#ffffff", ink: "#1f2328", mute: "#59636e", wall: "#dcdfe3", acc: "#c5050c" },
  dark: { bg: "#0d1117", ink: "#e6edf3", mute: "#9198a1", wall: "#2a2f36", acc: "#f0464d" },
};
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const md = (d) => `${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const f1 = (x) => x.toFixed(1);

async function gh(path) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: { accept: "application/vnd.github+json", "user-agent": "profile-cards", ...(process.env.GITHUB_TOKEN ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

async function facts(p) {
  const dates = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await gh(`/repos/${OWNER}/${p.repo}/commits?per_page=100&page=${page}`);
    if (!batch?.length) break;
    for (const c of batch) dates.push(new Date(c.commit.author.date));
    if (batch.length < 100) break;
  }
  const release = await gh(`/repos/${OWNER}/${p.repo}/releases/latest`);
  const runs = await gh(`/repos/${OWNER}/${p.repo}/actions/workflows/${p.workflow}/runs?per_page=1&status=completed`);
  const conclusion = runs?.workflow_runs?.[0]?.conclusion;
  const label = p.check ?? "tests";
  const build = conclusion === "success" ? `${label} passing` : conclusion ? `${label} failing` : null;
  const repo = await gh(`/repos/${OWNER}/${p.repo}`);
  return { dates: dates.sort((a, b) => a - b), version: release?.tag_name ?? null, build, created: new Date(repo?.created_at ?? 0) };
}

/** Group commits into columns: one per day for short histories, one per week for long ones. */
export function columns(dates) {
  if (!dates.length) return { cols: [], unit: "day" };
  const day = 864e5, start = Date.UTC(dates[0].getUTCFullYear(), dates[0].getUTCMonth(), dates[0].getUTCDate());
  const span = Math.floor((dates[dates.length - 1] - start) / day) + 1;
  const unit = span > 21 ? "week" : "day";
  const size = unit === "week" ? 7 : 1;
  const cols = Array(Math.ceil(span / size)).fill(0);
  for (const d of dates) cols[Math.floor((d - start) / day / size)]++;
  return { cols, unit };
}

export function card(p, f, theme, layout) {
  const c = THEMES[theme], narrow = layout === "narrow";
  const W = narrow ? 400 : 880, H = narrow ? 290 : 178;
  const { cols, unit } = columns(f.dates);
  const n = f.dates.length;
  const bx = narrow ? { x: 20, y: H - 118, w: W - 40, h: 80 } : { x: W - 330, y: 24, w: 306, h: H - 62 };
  const cw = Math.min(44, bx.w / Math.max(1, cols.length)), mx = Math.max(1, ...cols);
  let d = 0, per = 1;
  for (let pp = 1; pp <= 12; pp++) {
    const dd = Math.min(13, (cw - 2) / pp, (bx.h - 4) / Math.ceil(mx / pp));
    if (dd > d) { d = dd; per = pp; }
  }
  const x0 = bx.x + (bx.w - cw * cols.length) / 2, floor = bx.y + bx.h;
  let s = `<rect width="${W}" height="${H}" fill="${c.bg}"/>`;
  if (!narrow) s += `<line x1="${bx.x - 24}" y1="18" x2="${bx.x - 24}" y2="${H - 18}" stroke="${c.wall}"/>`;
  s += `<line x1="${f1(x0)}" y1="${floor}" x2="${f1(x0 + cw * cols.length)}" y2="${floor}" stroke="${c.wall}" stroke-width="2"/>`;
  let idx = 0;
  cols.forEach((v, i) => {
    for (let j = 0; j < v; j++) {
      idx++;
      const x = x0 + i * cw + (cw - per * d) / 2 + d / 2 + (j % per) * d, y = floor - d / 2 - Math.floor(j / per) * d - 1;
      const newest = idx === n;
      s += `<circle cx="${f1(x)}" cy="${f1(y)}" r="${((d / 2) * 0.86).toFixed(2)}" fill="${newest ? c.acc : c.ink}" fill-opacity="${newest ? 1 : (0.3 + (0.6 * idx) / n).toFixed(2)}"/>`;
    }
  });
  const range = n ? `${md(f.dates[0])}${md(f.dates[0]) !== md(f.dates[n - 1]) ? ` to ${md(f.dates[n - 1])}` : ""}` : "";
  s += `<text x="${f1(bx.x + bx.w / 2)}" y="${floor + 20}" font-size="12" fill="${c.mute}" text-anchor="middle">${n} commits, each a ball${unit === "week" ? ", by week" : ""} · ${range}</text>`;

  const tx = narrow ? 20 : 24, maxW = narrow ? 360 : 500;
  s += `<text x="${tx}" y="48" font-size="26" font-weight="700" letter-spacing="-.5" fill="${c.ink}">${esc(p.name)}${f.version ? `<tspan font-size="14" font-weight="400" fill="${c.mute}" dx="10">${esc(f.version)}</tspan>` : ""}</text>`;
  const words = p.line.split(" "), lines = [];
  let cur = "";
  const perLine = Math.floor(maxW / 7.6);
  for (const w of words) { if ((cur + " " + w).trim().length > perLine) { lines.push(cur.trim()); cur = w; } else cur += " " + w; }
  lines.push(cur.trim());
  lines.slice(0, 3).forEach((l, i) => (s += `<text x="${tx}" y="${78 + i * 21}" font-size="15" fill="${c.ink}">${esc(l)}</text>`));
  const fy = 78 + Math.min(lines.length, 3) * 21 + 12;
  const last = n ? `Last shipped ${md(f.dates[n - 1])}` : "No commits yet";
  const meta = [last, ...p.kind, f.build].filter(Boolean).join(" · ");
  s += `<circle cx="${tx + 4}" cy="${fy - 4}" r="4" fill="${c.acc}"/><text x="${tx + 14}" y="${fy}" font-size="13" fill="${c.mute}">${esc(meta)}</text>`;
  s += `<text x="${tx}" y="${fy + 22}" font-size="13" fill="${c.ink}" text-decoration="underline">${esc(p.link)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',Arial,sans-serif"><title>${esc(p.name)}: ${esc(p.line)}</title>${s}</svg>`;
}

const cardTag = (p) => `<a href="https://github.com/${OWNER}/${p.repo}">
  <picture>
    <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="cards/${p.repo}-dark-narrow.svg">
    <source media="(max-width: 600px)" srcset="cards/${p.repo}-light-narrow.svg">
    <source media="(prefers-color-scheme: dark)" srcset="cards/${p.repo}-dark-wide.svg">
    <img src="cards/${p.repo}-light-wide.svg" width="880" alt="${esc(p.name)}: ${esc(p.line)}">
  </picture>
</a>`;

/** The newest project gets the demo GIF; the rest follow as cards, newest first. */
export function projectsSection(list) {
  const [top, ...rest] = list;
  const out = [`**Latest build.** ${esc(top.name)}, started ${md(top.started)}.`, "", cardTag(top)];
  if (top.gif) out.push("", `<a href="https://github.com/${OWNER}/${top.repo}"><img src="${top.gif}" width="880" alt="${esc(top.gifAlt ?? top.name)}"></a>`);
  for (const p of rest) out.push("", cardTag(p));
  return out.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const projects = JSON.parse(await readFile(new URL("./projects.json", import.meta.url)));
  await mkdir("cards", { recursive: true });
  for (const p of projects) {
    const f = await facts(p);
    p.created = f.created;
    p.started = f.dates[0] ?? f.created; // a repo can be created long after the work began
    for (const theme of ["light", "dark"])
      for (const layout of ["wide", "narrow"]) await writeFile(`cards/${p.repo}-${theme}-${layout}.svg`, card(p, f, theme, layout));
    console.log(`${p.repo}: ${f.dates.length} commits, ${f.version ?? "no release"}, ${f.build ?? "no CI"}`);
  }
  projects.sort((a, b) => b.created - a.created);
  const readme = await readFile("README.md", "utf8");
  const re = /(<!-- projects:start -->)[\s\S]*?(<!-- projects:end -->)/;
  if (!re.test(readme)) throw new Error("README is missing the projects markers");
  await writeFile("README.md", readme.replace(re, (_, a, b) => `${a}\n${projectsSection(projects)}\n${b}`));
}
