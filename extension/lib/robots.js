// Minimal robots.txt parser (RFC 9309): groups for "*" (or a named agent),
// Allow/Disallow with "*" and "$" wildcards, longest match wins, Allow wins ties.

export function parseRobots(text, agent = 'schemastudio') {
  const groups = [];
  let cur = null; let lastWasAgent = false;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase(); const val = m[2].trim();
    if (key === 'user-agent') {
      if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (!cur) continue;
      if ((key === 'allow' || key === 'disallow') && val) cur.rules.push({ allow: key === 'allow', path: val });
      if (key === 'crawl-delay' && !isNaN(Number(val))) cur.crawlDelay = Number(val);
    }
  }
  const a = agent.toLowerCase();
  const group = groups.find((g) => g.agents.some((x) => x !== '*' && a.includes(x))) || groups.find((g) => g.agents.includes('*'));
  const rules = (group?.rules || []).map((r) => ({ ...r, re: toRe(r.path) }));
  return {
    crawlDelay: group?.crawlDelay || 0,
    allowed(url) {
      let p;
      try { const u = new URL(url); p = u.pathname + u.search; } catch { return true; }
      let best = null;
      for (const r of rules) {
        if (!r.re.test(p)) continue;
        if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
      }
      return !best || best.allow;
    },
  };
}

function toRe(path) {
  const anchored = path.endsWith('$');
  const body = (anchored ? path.slice(0, -1) : path).split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp('^' + body + (anchored ? '$' : ''));
}
