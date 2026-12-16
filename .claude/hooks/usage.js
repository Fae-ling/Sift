#!/usr/bin/env node
// Token usage summary for Claude Code sessions. No dependencies.
//
//   As a Stop hook (see .claude/settings.json): reads the hook's JSON from stdin and
//   saves a summary of this session to the usage folder. Never blocks the session.
//
//   node .claude/hooks/usage.js report [--days 7] [--scan] [--dir <folder>]
//     Prints the weekly report as Markdown. --scan reads the raw transcripts in
//     ~/.claude/projects/ instead of the saved summaries (useful on your own computer
//     the first time: --scan --days 30).
//
// Usage folder: $CLAUDE_USAGE_DIR, else /mnt/project-files/token-usage/ in a claude.ai
// project, else ~/.claude/usage-log/. Optional prices: <usage folder>/prices.json,
// e.g. {"claude-opus": 5, "claude-sonnet": 3, "claude-haiku": 1} ($ per million input tokens).

'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

const PROJECTS_DIR = path.join(os.homedir(), '.claude', 'projects');

function usageDir() {
  if (process.env.CLAUDE_USAGE_DIR) return process.env.CLAUDE_USAGE_DIR;
  try {
    if (fs.statSync('/mnt/project-files').isDirectory()) return '/mnt/project-files/token-usage';
  } catch {}
  return path.join(os.homedir(), '.claude', 'usage-log');
}

// Input-equivalent tokens: the price ratios are the same for every current model.
function iet(u) {
  return u.input + 1.25 * u.cw5m + 2 * u.cw1h + 0.1 * u.cacheRead + 5 * u.output;
}

function emptyTokens() {
  return { requests: 0, input: 0, cw5m: 0, cw1h: 0, cacheRead: 0, output: 0 };
}

function addTokens(a, b) {
  for (const k of Object.keys(a)) a[k] += b[k] || 0;
}

function textLength(content) {
  if (content == null) return 0;
  if (typeof content === 'string') return content.length;
  if (Array.isArray(content)) {
    let n = 0;
    for (const c of content) {
      if (c && typeof c.text === 'string') n += c.text.length;
      else if (c && c.type === 'image') n += 6000; // roughly 1.5k tokens per image
      else n += JSON.stringify(c || '').length;
    }
    return n;
  }
  return JSON.stringify(content).length;
}

// Reads one transcript file (and its subagent transcripts) into a session summary.
function summarise(file) {
  const files = [file];
  const subDir = path.join(file.replace(/\.jsonl$/, ''), 'subagents');
  try {
    for (const f of fs.readdirSync(subDir)) if (f.endsWith('.jsonl')) files.push(path.join(subDir, f));
  } catch {}

  const s = {
    session: path.basename(file, '.jsonl'),
    project: '',
    branch: '',
    start: null,
    end: null,
    byModel: {},
    total: emptyTokens(),
    peakContext: 0,
    subagentIet: 0,
    tools: {},
    userPrompts: 0,
  };
  const seen = new Set();
  const toolNames = {};

  for (const f of files) {
    const isSub = f !== file;
    let lines;
    try {
      lines = fs.readFileSync(f, 'utf8').split('\n');
    } catch {
      continue;
    }
    for (const line of lines) {
      if (!line) continue;
      let d;
      try {
        d = JSON.parse(line);
      } catch {
        continue;
      }
      if (d.timestamp) {
        if (!s.start || d.timestamp < s.start) s.start = d.timestamp;
        if (!s.end || d.timestamp > s.end) s.end = d.timestamp;
      }
      if (!s.project && d.cwd) s.project = path.basename(d.cwd);
      if (!s.branch && d.gitBranch) s.branch = d.gitBranch;
      const m = d.message;
      if (!m) continue;

      if (d.type === 'assistant') {
        for (const c of Array.isArray(m.content) ? m.content : []) {
          if (c.type === 'tool_use') toolNames[c.id] = c.name;
        }
        const u = m.usage;
        // One API response is written as several lines (one per content block).
        const key = m.id || d.requestId || d.uuid;
        if (!u || seen.has(key) || m.model === '<synthetic>') continue;
        seen.add(key);
        const cc = u.cache_creation || {};
        const cwTotal = u.cache_creation_input_tokens || 0;
        const cw1h = cc.ephemeral_1h_input_tokens || 0;
        const t = {
          requests: 1,
          input: u.input_tokens || 0,
          cw1h,
          cw5m: cc.ephemeral_5m_input_tokens != null ? cc.ephemeral_5m_input_tokens : cwTotal - cw1h,
          cacheRead: u.cache_read_input_tokens || 0,
          output: u.output_tokens || 0,
        };
        const model = m.model || 'unknown';
        s.byModel[model] = s.byModel[model] || emptyTokens();
        addTokens(s.byModel[model], t);
        addTokens(s.total, t);
        if (isSub) s.subagentIet += iet(t);
        const ctx = t.input + cwTotal + t.cacheRead;
        if (ctx > s.peakContext) s.peakContext = ctx;
      } else if (d.type === 'user') {
        const content = m.content;
        if (typeof content === 'string') {
          if (!isSub) s.userPrompts++;
          continue;
        }
        for (const c of Array.isArray(content) ? content : []) {
          if (c.type !== 'tool_result') continue;
          const name = toolNames[c.tool_use_id] || 'unknown';
          const tok = Math.round(textLength(c.content) / 4);
          const e = (s.tools[name] = s.tools[name] || { calls: 0, tokens: 0, largest: 0 });
          e.calls++;
          e.tokens += tok;
          if (tok > e.largest) e.largest = tok;
        }
      }
    }
  }
  s.iet = Math.round(iet(s.total));
  s.subagentIet = Math.round(s.subagentIet);
  return s;
}

function saveSummary(s) {
  const dir = usageDir();
  fs.mkdirSync(dir, { recursive: true });
  const day = (s.start || new Date().toISOString()).slice(0, 10);
  const file = path.join(dir, `${day}_${s.session}.json`);
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(s, null, 1));
  fs.renameSync(tmp, file);
}

function runHook() {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => (raw += c));
  process.stdin.on('end', () => {
    try {
      const input = JSON.parse(raw || '{}');
      if (input.transcript_path && fs.existsSync(input.transcript_path)) {
        saveSummary(summarise(input.transcript_path));
      }
    } catch (e) {
      process.stderr.write(`usage hook: ${e.message}\n`);
    }
    process.exit(0); // never block or fail the session
  });
}

// ---------- report ----------

function listTranscripts(dir) {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    // Each project folder holds <session>.jsonl; subagents live in <session>/subagents/.
    if (e.isDirectory()) {
      for (const f of fs.readdirSync(path.join(dir, e.name))) {
        if (f.endsWith('.jsonl')) out.push(path.join(dir, e.name, f));
      }
    }
  }
  return out;
}

function loadSummaries(opts) {
  const since = new Date(Date.now() - opts.days * 86400000).toISOString();
  const all = [];
  if (opts.scan) {
    for (const f of listTranscripts(PROJECTS_DIR)) {
      try {
        if (fs.statSync(f).mtime.toISOString() < since) continue;
      } catch {
        continue;
      }
      const s = summarise(f);
      if (s.total.requests) all.push(s);
    }
  } else {
    let files = [];
    try {
      files = fs.readdirSync(opts.dir).filter((f) => f.endsWith('.json') && f !== 'prices.json');
    } catch {}
    for (const f of files) {
      try {
        all.push(JSON.parse(fs.readFileSync(path.join(opts.dir, f), 'utf8')));
      } catch {}
    }
  }
  return all.filter((s) => (s.end || s.start || '') >= since);
}

function loadPrices(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'prices.json'), 'utf8'));
  } catch {
    return null;
  }
}

function dollars(model, ietTokens, prices) {
  if (!prices) return null;
  const key = Object.keys(prices)
    .sort((a, b) => b.length - a.length)
    .find((k) => model.startsWith(k));
  return key == null ? null : (ietTokens / 1e6) * prices[key];
}

const fmt = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'k' : String(Math.round(n)));
const money = (n) => (n == null ? '' : ' ($' + n.toFixed(2) + ')');

function report(opts) {
  const sessions = loadSummaries(opts);
  const prices = loadPrices(opts.dir);
  const out = [];
  out.push(`# Token usage, last ${opts.days} days`);
  out.push('');
  out.push(`Source: ${opts.scan ? PROJECTS_DIR + ' (transcripts)' : opts.dir + ' (saved summaries)'}`);
  if (!sessions.length) {
    out.push('', 'No sessions found. Is the Stop hook installed? Try --scan on your own computer.');
    return out.join('\n');
  }

  const total = emptyTokens();
  const byModel = {};
  const tools = {};
  let totalIet = 0;
  let subIet = 0;
  let totalCost = 0;
  let anyCost = false;
  for (const s of sessions) {
    addTokens(total, s.total);
    totalIet += s.iet;
    subIet += s.subagentIet || 0;
    let cost = 0;
    let has = false;
    for (const [m, t] of Object.entries(s.byModel)) {
      byModel[m] = byModel[m] || emptyTokens();
      addTokens(byModel[m], t);
      const d = dollars(m, iet(t), prices);
      if (d != null) {
        cost += d;
        has = true;
      }
    }
    s.cost = has ? cost : null;
    if (has) {
      totalCost += cost;
      anyCost = true;
    }
    for (const [n, t] of Object.entries(s.tools || {})) {
      const e = (tools[n] = tools[n] || { calls: 0, tokens: 0, largest: 0 });
      e.calls += t.calls;
      e.tokens += t.tokens;
      e.largest = Math.max(e.largest, t.largest);
    }
  }

  out.push('');
  out.push('## Totals');
  out.push('');
  out.push(`- Sessions: ${sessions.length}, API requests: ${total.requests}`);
  out.push(`- IET (input-equivalent tokens): **${fmt(totalIet)}**${anyCost ? money(totalCost) : ''}`);
  out.push(`- Of which subagents: ${fmt(subIet)} (${totalIet ? Math.round((100 * subIet) / totalIet) : 0}%)`);
  out.push(
    `- Raw: input ${fmt(total.input)}, cache write ${fmt(total.cw5m + total.cw1h)} (1h: ${fmt(total.cw1h)}), cache read ${fmt(total.cacheRead)}, output ${fmt(total.output)}`,
  );
  const hit = total.cacheRead / Math.max(1, total.input + total.cw5m + total.cw1h + total.cacheRead);
  out.push(`- Cache hit rate: ${Math.round(hit * 100)}%`);

  out.push('', '## By model', '', '| Model | Requests | IET | Share |', '|---|---:|---:|---:|');
  for (const [m, t] of Object.entries(byModel).sort((a, b) => iet(b[1]) - iet(a[1]))) {
    out.push(`| ${m} | ${t.requests} | ${fmt(iet(t))}${money(dollars(m, iet(t), prices))} | ${Math.round((100 * iet(t)) / totalIet)}% |`);
  }

  out.push('', '## Most expensive sessions', '', '| Day | Project / branch | Prompts | Requests | IET | Peak context |', '|---|---|---:|---:|---:|---:|');
  for (const s of [...sessions].sort((a, b) => b.iet - a.iet).slice(0, 10)) {
    const flag = s.peakContext > 150000 ? ' ⚠' : '';
    out.push(
      `| ${(s.start || '').slice(0, 10)} | ${s.project}${s.branch ? ' / ' + s.branch : ''} | ${s.userPrompts} | ${s.total.requests} | ${fmt(s.iet)}${money(s.cost)} | ${fmt(s.peakContext)}${flag} |`,
    );
  }
  const big = sessions.filter((s) => s.peakContext > 150000).length;
  if (big) out.push('', `${big} session(s) went above 150k context (⚠). Every turn after that is expensive.`);

  out.push('', '## What fills the context (tool results, ~4 chars per token)', '', '| Tool | Calls | Tokens | Avg | Largest |', '|---|---:|---:|---:|---:|');
  for (const [n, t] of Object.entries(tools).sort((a, b) => b[1].tokens - a[1].tokens).slice(0, 12)) {
    out.push(`| ${n} | ${t.calls} | ${fmt(t.tokens)} | ${fmt(t.tokens / t.calls)} | ${fmt(t.largest)} |`);
  }
  return out.join('\n');
}

function parseArgs(argv) {
  const opts = { days: 7, scan: false, dir: usageDir() };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--days') opts.days = Number(argv[++i]) || 7;
    else if (argv[i] === '--scan') opts.scan = true;
    else if (argv[i] === '--dir') opts.dir = argv[++i];
  }
  return opts;
}

if (require.main === module) {
  if (process.argv[2] === 'report') {
    console.log(report(parseArgs(process.argv.slice(3))));
  } else {
    runHook();
  }
}

module.exports = { summarise, iet, report };
