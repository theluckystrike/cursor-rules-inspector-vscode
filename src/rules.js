'use strict';
// Offline parser, token estimator, conflict/duplicate detector and secret/URL scanner for
// .cursorrules, .cursor/rules/*.mdc, CLAUDE.md, AGENTS.md and copilot-instructions.md.
// Plain JS, zero network.

const SECRET_PATTERNS = [
  { name: 'Anthropic API key (sk-ant-)', re: /\bsk-ant-[A-Za-z0-9_-]{8,}/ },
  { name: 'API key (sk-)', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{12,}/ },
  { name: 'GitHub token (ghp_/github_pat_)', re: /\b(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{10,}|\bgithub_pat_[A-Za-z0-9_]{12,}/ },
  { name: 'Live secret key (rk_live_/sk_live_)', re: /\b(?:rk|sk)_live_[A-Za-z0-9]{8,}/ },
  { name: 'Bearer token', re: /\bBearer\s+(?!\$\{)(?!\$)[A-Za-z0-9._~+/=-]{8,}/i },
  { name: 'AWS access key (AKIA)', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Google API key (AIza)', re: /\bAIza[0-9A-Za-z_-]{20,}/ },
  { name: 'Embedded database password', re: /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis):\/\/[^/\s:@]*:[^/\s@]+@/i },
];

const URL_RE = /\bhttps?:\/\/[^\s)>"'`]+/gi;

const CONFLICT_PAIRS = [
  {
    topic: 'Indentation style',
    aLabel: 'Use tabs',
    aRe: /\b(?:always\s+use|use|prefer)\s+tabs\b/i,
    bLabel: 'Use spaces',
    bRe: /\b(?:always\s+use|use|prefer)\s+(?:\d+\s+)?spaces\b/i,
  },
  {
    topic: 'Quote style',
    aLabel: 'Single quotes',
    aRe: /\b(?:use|prefer|always)\s+single\s+quotes\b/i,
    bLabel: 'Double quotes',
    bRe: /\b(?:use|prefer|always)\s+double\s+quotes\b/i,
  },
  {
    topic: 'Semicolons',
    aLabel: 'Require semicolons',
    aRe: /\b(?:always\s+use|require|include)\s+semicolons\b/i,
    bLabel: 'Omit semicolons',
    bRe: /\b(?:no|omit|avoid|never\s+use)\s+semicolons\b/i,
  },
  {
    topic: 'Package manager',
    aLabel: 'Use npm',
    aRe: /\b(?:always\s+use|use)\s+npm\b(?!\s+scripts)/i,
    bLabel: 'Use pnpm/yarn',
    bRe: /\b(?:always\s+use|use)\s+(?:pnpm|yarn|bun)\b/i,
  },
  {
    topic: 'TypeScript any',
    aLabel: 'Forbid any',
    aRe: /\b(?:never\s+use|forbid|avoid|ban|no)\s+[`']?any[`']?\b/i,
    bLabel: 'Allow any',
    bRe: /\b(?:allow|permit|use)\s+[`']?any[`']?\s+(?:type|freely|when)\b/i,
  },
  {
    topic: 'Test requirement',
    aLabel: 'Always write tests',
    aRe: /\b(?:always\s+write|require|must\s+add)\s+(?:unit\s+)?tests\b/i,
    bLabel: 'Skip tests',
    bRe: /\b(?:skip|do\s+not\s+write|omit|no)\s+(?:unit\s+)?tests\b/i,
  },
];

function estimateTokens(text) {
  const s = String(text || '').trim();
  if (!s) return 0;
  // ~4 chars per token blended with word count * 1.3
  const byChars = Math.ceil(s.length / 4);
  const words = s.split(/\s+/).filter(Boolean).length;
  const byWords = Math.ceil(words * 1.3);
  return Math.round((byChars + byWords) / 2);
}

function parseFrontmatter(rawText) {
  const lines = rawText.split(/\r?\n/);
  if (lines[0] !== '---') {
    return { hasFrontmatter: false, entries: [], globs: [], alwaysApply: null, description: '', bodyStartLine: 1, bodyLines: lines };
  }
  let endIdx = -1;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') {
      endIdx = i;
      break;
    }
  }
  if (endIdx < 0) {
    return { hasFrontmatter: false, entries: [], globs: [], alwaysApply: null, description: '', bodyStartLine: 1, bodyLines: lines };
  }
  const fmLines = lines.slice(1, endIdx);
  const entries = [];
  let currentKey = '';
  const globs = [];
  let alwaysApply = null;
  let description = '';

  for (let i = 0; i < fmLines.length; i += 1) {
    const line = fmLines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const listMatch = line.match(/^\s*-\s+(.*)$/);
    if (listMatch && currentKey) {
      const val = listMatch[1].trim().replace(/^['"]|['"]$/g, '');
      const prev = entries[entries.length - 1];
      if (prev) {
        if (!Array.isArray(prev.value)) prev.value = prev.value ? [prev.value] : [];
        prev.value.push(val);
      }
      if (currentKey === 'globs' && val) globs.push(val);
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (kv) {
      currentKey = kv[1].trim();
      const rawVal = kv[2].trim();
      let val = rawVal.replace(/^['"]|['"]$/g, '');
      if (currentKey === 'globs' && val) {
        if (val.startsWith('[') && val.endsWith(']')) {
          const parts = val.slice(1, -1).split(',').map((p) => p.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
          globs.push(...parts);
          val = parts;
        } else {
          const parts = val.split(',').map((p) => p.trim()).filter(Boolean);
          globs.push(...parts);
        }
      } else if (currentKey === 'alwaysApply') {
        if (/^true$/i.test(val)) alwaysApply = true;
        else if (/^false$/i.test(val)) alwaysApply = false;
      } else if (currentKey === 'description') {
        description = val;
      }
      entries.push({ key: currentKey, value: val, line: i + 2 });
    }
  }

  return {
    hasFrontmatter: true,
    entries,
    globs,
    alwaysApply,
    description,
    bodyStartLine: endIdx + 2,
    bodyLines: lines.slice(endIdx + 1),
  };
}

function normalizeDirective(line) {
  return String(line || '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^\d+\.\s+/, '')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function detectFormat(fileName, hasFrontmatter) {
  const lower = String(fileName || '').toLowerCase();
  if (lower === '.cursorrules') return 'Cursor Rules (.cursorrules)';
  if (lower.endsWith('.mdc')) return 'Cursor MDC Rule (.mdc)';
  if (lower === 'claude.md') return 'Claude Code Guide (CLAUDE.md)';
  if (lower === 'agents.md') return 'Agents Guide (AGENTS.md)';
  if (lower === 'copilot-instructions.md') return 'Copilot Instructions';
  return hasFrontmatter ? 'MDC Rule File' : 'AI Rules File';
}

function parseRulesFile(input, fileName = '.cursorrules', opts = {}) {
  const warnThreshold = Number(opts.tokenWarnThreshold) || 4000;
  const rawText = Buffer.isBuffer(input) ? input.toString('utf8') : String(input || '');
  const fm = parseFrontmatter(rawText);
  const format = detectFormat(fileName, fm.hasFrontmatter);

  const sections = [];
  let cur = {
    index: 1,
    title: '(Top-level Rules)',
    level: 0,
    startLine: fm.bodyStartLine,
    endLine: fm.bodyStartLine,
    lines: [],
    directives: [],
    findings: [],
  };

  let inFence = false;
  for (let i = 0; i < fm.bodyLines.length; i += 1) {
    const lineNo = fm.bodyStartLine + i;
    const line = fm.bodyLines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      cur.lines.push(line);
      cur.endLine = lineNo;
      continue;
    }
    const heading = !inFence ? line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/) : null;
    if (heading) {
      if (cur.lines.some((l) => l.trim()) || sections.length > 0) {
        if (cur.lines.some((l) => l.trim()) || cur.level > 0) sections.push(cur);
      }
      cur = {
        index: sections.length + 1,
        title: heading[2].trim(),
        level: heading[1].length,
        startLine: lineNo,
        endLine: lineNo,
        lines: [],
        directives: [],
        findings: [],
      };
      continue;
    }
    cur.lines.push(line);
    cur.endLine = lineNo;
    const trimmed = line.trim();
    if (!inFence && trimmed && (/^[-*+]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed))) {
      cur.directives.push({ line: lineNo, text: trimmed, norm: normalizeDirective(trimmed) });
    }
  }
  if (cur.lines.some((l) => l.trim()) || cur.level > 0 || sections.length === 0) {
    sections.push(cur);
  }

  const findings = [];
  const urls = [];
  const seenDirectives = new Map();
  const conflictHits = CONFLICT_PAIRS.map(() => ({ a: [], b: [] }));

  for (let sIdx = 0; sIdx < sections.length; sIdx += 1) {
    const sec = sections[sIdx];
    sec.index = sIdx + 1;
    sec.body = sec.lines.join('\n').trim();
    sec.lineCount = sec.lines.length;
    sec.wordCount = sec.body ? sec.body.split(/\s+/).filter(Boolean).length : 0;
    sec.tokens = estimateTokens(sec.title + '\n' + sec.body);
    sec.directiveCount = sec.directives.length;
    sec.secretCount = 0;
    sec.urlCount = 0;
    sec.conflictCount = 0;
    sec.duplicateCount = 0;

    // Scan lines for secrets, URLs, conflicts
    for (let li = 0; li < sec.lines.length; li += 1) {
      const text = sec.lines[li];
      const lineNo = sec.startLine + (sec.level > 0 ? 1 : 0) + li;

      for (const pat of SECRET_PATTERNS) {
        if (pat.re.test(text)) {
          sec.secretCount += 1;
          const f = {
            severity: 'error',
            category: 'Secret',
            section: sec.title,
            line: lineNo,
            finding: `Potential hardcoded ${pat.name} on line ${lineNo}. Remove credentials from AI rule files.`,
          };
          sec.findings.push(f);
          findings.push(f);
          break;
        }
      }

      const foundUrls = text.match(URL_RE) || [];
      for (const rawUrl of foundUrls) {
        const cleanUrl = rawUrl.replace(/[.,;]+$/, '');
        sec.urlCount += 1;
        const isInsecure = cleanUrl.toLowerCase().startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(cleanUrl);
        urls.push({ section: sec.title, line: lineNo, url: cleanUrl, insecure: isInsecure });
        if (isInsecure) {
          const f = {
            severity: 'warning',
            category: 'URL',
            section: sec.title,
            line: lineNo,
            finding: `Unencrypted remote URL (${cleanUrl}) on line ${lineNo}. Prefer HTTPS.`,
          };
          sec.findings.push(f);
          findings.push(f);
          break;
        }
      }

      for (let ci = 0; ci < CONFLICT_PAIRS.length; ci += 1) {
        const pair = CONFLICT_PAIRS[ci];
        if (pair.aRe.test(text)) conflictHits[ci].a.push({ section: sec.title, sectionIdx: sec.index, line: lineNo, text: text.trim() });
        if (pair.bRe.test(text)) conflictHits[ci].b.push({ section: sec.title, sectionIdx: sec.index, line: lineNo, text: text.trim() });
      }
    }

    // Duplicate directive check
    for (const d of sec.directives) {
      if (d.norm.length < 14) continue;
      if (seenDirectives.has(d.norm)) {
        const first = seenDirectives.get(d.norm);
        sec.duplicateCount += 1;
        const f = {
          severity: 'warning',
          category: 'Duplicate',
          section: sec.title,
          line: d.line,
          finding: `Duplicate instruction on line ${d.line} (first seen in "${first.section}" on line ${first.line}): "${d.text.slice(0, 80)}"`,
        };
        sec.findings.push(f);
        findings.push(f);
      } else {
        seenDirectives.set(d.norm, { section: sec.title, line: d.line });
      }
    }
  }

  // Record cross-section conflicts
  for (let ci = 0; ci < CONFLICT_PAIRS.length; ci += 1) {
    const pair = CONFLICT_PAIRS[ci];
    const hits = conflictHits[ci];
    if (hits.a.length && hits.b.length) {
      const a0 = hits.a[0];
      const b0 = hits.b[0];
      const f = {
        severity: 'error',
        category: 'Conflict',
        section: b0.section,
        line: b0.line,
        finding: `Conflicting ${pair.topic}: "${pair.aLabel}" (${a0.section}, L${a0.line}) vs "${pair.bLabel}" (${b0.section}, L${b0.line}).`,
      };
      findings.push(f);
      const secA = sections.find((s) => s.index === a0.sectionIdx);
      const secB = sections.find((s) => s.index === b0.sectionIdx);
      if (secA) { secA.conflictCount += 1; secA.findings.push(f); }
      if (secB && secB !== secA) { secB.conflictCount += 1; secB.findings.push(f); }
    }
  }

  // Frontmatter checks for .mdc
  if (String(fileName).toLowerCase().endsWith('.mdc') && !fm.hasFrontmatter) {
    findings.push({
      severity: 'warning',
      category: 'Frontmatter',
      section: '(Frontmatter)',
      line: 1,
      finding: 'Missing YAML frontmatter block (description, globs, alwaysApply) in .mdc file.',
    });
  }
  for (const g of fm.globs) {
    if (g.includes('\\') || /\s/.test(g)) {
      findings.push({
        severity: 'warning',
        category: 'Glob',
        section: '(Frontmatter)',
        line: 1,
        finding: `Glob pattern "${g}" contains backslashes or spaces; use forward-slash POSIX globs.`,
      });
    }
  }

  const totalTokens = estimateTokens(rawText);
  if (totalTokens > warnThreshold) {
    findings.push({
      severity: 'warning',
      category: 'Token Budget',
      section: '(Document)',
      line: 1,
      finding: `Estimated token budget (${totalTokens.toLocaleString()} tokens) exceeds the ${warnThreshold.toLocaleString()} token threshold. Split rules into glob-scoped .mdc files.`,
    });
  }

  // Compute per-section risk status
  for (const sec of sections) {
    const errs = sec.findings.filter((f) => f.severity === 'error').length;
    const warns = sec.findings.filter((f) => f.severity === 'warning').length;
    sec.errorCount = errs;
    sec.warningCount = warns;
    sec.status = errs > 0 ? 'error' : (warns > 0 ? 'warning' : 'ok');
  }

  const errorCount = findings.filter((f) => f.severity === 'error').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const conflictCount = findings.filter((f) => f.category === 'Conflict').length;
  const duplicateCount = findings.filter((f) => f.category === 'Duplicate').length;
  const secretCount = findings.filter((f) => f.category === 'Secret').length;

  return {
    fileName,
    format,
    frontmatter: fm,
    sections,
    findings,
    urls,
    stats: {
      sectionCount: sections.length,
      directiveCount: sections.reduce((acc, s) => acc + s.directiveCount, 0),
      totalTokens,
      totalWords: rawText.trim() ? rawText.trim().split(/\s+/).length : 0,
      totalLines: rawText.split(/\r?\n/).length,
      globCount: fm.globs.length,
      urlCount: urls.length,
      secretCount,
      conflictCount,
      duplicateCount,
      errorCount,
      warningCount,
    },
  };
}

function buildAuditMarkdown(entries) {
  const lines = ['# AI Rules Conflict & Token Budget Audit', ''];
  let totalTokens = 0;
  let totalErrors = 0;
  let totalWarnings = 0;
  for (const e of entries) {
    totalTokens += e.parsed.stats.totalTokens;
    totalErrors += e.parsed.stats.errorCount;
    totalWarnings += e.parsed.stats.warningCount;
  }
  lines.push(`- **Files scanned:** ${entries.length}`);
  lines.push(`- **Combined token budget:** ~${totalTokens.toLocaleString()} tokens`);
  lines.push(`- **Errors:** ${totalErrors}`);
  lines.push(`- **Warnings:** ${totalWarnings}`);
  lines.push('');
  lines.push('## Summary by File');
  lines.push('');
  lines.push('| File | Format | Sections | Directives | Est. Tokens | Globs | Errors | Warnings |');
  lines.push('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const e of entries) {
    const s = e.parsed.stats;
    lines.push(`| \`${e.fileName}\` | ${e.parsed.format} | ${s.sectionCount} | ${s.directiveCount} | ${s.totalTokens} | ${s.globCount} | ${s.errorCount} | ${s.warningCount} |`);
  }
  lines.push('');
  lines.push('## Findings');
  lines.push('');
  let any = false;
  for (const e of entries) {
    if (!e.parsed.findings.length) continue;
    any = true;
    lines.push(`### ${e.fileName}`);
    lines.push('');
    for (const f of e.parsed.findings) {
      lines.push(`- **[${f.severity.toUpperCase()}] ${f.category}** (${f.section}, L${f.line}): ${f.finding}`);
    }
    lines.push('');
  }
  if (!any) lines.push('No conflicts, duplicates, secret leaks or budget warnings were found.');
  return lines.join('\n') + '\n';
}

function buildDiffMarkdown(leftName, leftParsed, rightName, rightParsed) {
  const lines = [`# AI Rules Diff: ${leftName} vs ${rightName}`, ''];
  const lTok = leftParsed.stats.totalTokens;
  const rTok = rightParsed.stats.totalTokens;
  const delta = rTok - lTok;
  lines.push(`- **${leftName}:** ${leftParsed.stats.sectionCount} sections, ${leftParsed.stats.directiveCount} directives, ~${lTok} tokens`);
  lines.push(`- **${rightName}:** ${rightParsed.stats.sectionCount} sections, ${rightParsed.stats.directiveCount} directives, ~${rTok} tokens`);
  lines.push(`- **Token delta:** ${delta >= 0 ? '+' : ''}${delta} tokens`);
  lines.push('');

  const leftMap = new Map(leftParsed.sections.map((s) => [s.title.toLowerCase(), s]));
  const rightMap = new Map(rightParsed.sections.map((s) => [s.title.toLowerCase(), s]));
  const allKeys = [...new Set([...leftMap.keys(), ...rightMap.keys()])];

  lines.push('## Section Comparison');
  lines.push('');
  lines.push(`| Section | Status | ${leftName} Tokens | ${rightName} Tokens | Delta |`);
  lines.push('| --- | --- | ---: | ---: | ---: |');
  for (const k of allKeys) {
    const l = leftMap.get(k);
    const r = rightMap.get(k);
    const title = (r || l).title;
    if (!l) {
      lines.push(`| ${title} | Added | 0 | ${r.tokens} | +${r.tokens} |`);
    } else if (!r) {
      lines.push(`| ${title} | Removed | ${l.tokens} | 0 | -${l.tokens} |`);
    } else {
      const same = l.body === r.body;
      const d = r.tokens - l.tokens;
      lines.push(`| ${title} | ${same ? 'Unchanged' : 'Changed'} | ${l.tokens} | ${r.tokens} | ${d >= 0 ? '+' : ''}${d} |`);
    }
  }
  lines.push('');

  const lGlobs = new Set(leftParsed.frontmatter.globs);
  const rGlobs = new Set(rightParsed.frontmatter.globs);
  if (lGlobs.size || rGlobs.size) {
    lines.push('## Frontmatter Globs');
    lines.push('');
    lines.push(`- **${leftName}:** ${[...lGlobs].join(', ') || '(none)'}`);
    lines.push(`- **${rightName}:** ${[...rGlobs].join(', ') || '(none)'}`);
    lines.push('');
  }
  return lines.join('\n') + '\n';
}

function buildPromptBundleMarkdown(parsed, sourceName) {
  const lines = [`# Normalized Team Rules Pack (${sourceName})`, ''];
  if (parsed.frontmatter.hasFrontmatter) {
    lines.push('## Metadata');
    lines.push('');
    if (parsed.frontmatter.description) lines.push(`- **Description:** ${parsed.frontmatter.description}`);
    if (parsed.frontmatter.globs.length) lines.push(`- **Globs:** ${parsed.frontmatter.globs.map((g) => `\`${g}\``).join(', ')}`);
    if (parsed.frontmatter.alwaysApply !== null) lines.push(`- **Always Apply:** ${parsed.frontmatter.alwaysApply}`);
    lines.push('');
  }
  const seen = new Set();
  for (const sec of parsed.sections) {
    lines.push(`## ${sec.title}`);
    lines.push('');
    if (sec.directives.length) {
      for (const d of sec.directives) {
        if (seen.has(d.norm)) continue;
        seen.add(d.norm);
        lines.push(`- ${d.text.replace(/^[-*+]\s+|^\d+\.\s+/, '')}`);
      }
    } else if (sec.body) {
      lines.push(sec.body);
    }
    lines.push('');
  }
  return lines.join('\n').trim() + '\n';
}

function buildPromptBundleJson(parsed, sourceName) {
  const seen = new Set();
  const sections = parsed.sections.map((sec) => {
    const deduped = [];
    for (const d of sec.directives) {
      if (seen.has(d.norm)) continue;
      seen.add(d.norm);
      deduped.push(d.text.replace(/^[-*+]\s+|^\d+\.\s+/, ''));
    }
    return {
      title: sec.title,
      level: sec.level,
      estimatedTokens: sec.tokens,
      directives: deduped,
    };
  });
  return JSON.stringify({
    source: sourceName,
    format: parsed.format,
    frontmatter: {
      description: parsed.frontmatter.description,
      globs: parsed.frontmatter.globs,
      alwaysApply: parsed.frontmatter.alwaysApply,
    },
    stats: parsed.stats,
    sections,
  }, null, 2) + '\n';
}

module.exports = {
  estimateTokens,
  parseFrontmatter,
  parseRulesFile,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildPromptBundleMarkdown,
  buildPromptBundleJson,
};
