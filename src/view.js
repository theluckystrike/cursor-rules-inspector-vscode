'use strict';
// View model for AI Rules & CLAUDE.md Inspector: pagination, search/filter, frontmatter and findings.

class RulesViewModel {
  constructor(parsed, name, fileSize) {
    this.parsed = parsed;
    this.name = name;
    this.fileSize = fileSize;
    this.filter = { text: '', status: '' };
    this.filtered = parsed.sections.slice();
  }

  summary() {
    const s = this.parsed.stats;
    return {
      name: this.name,
      fileSize: this.fileSize,
      format: this.parsed.format,
      sectionCount: s.sectionCount,
      directiveCount: s.directiveCount,
      totalTokens: s.totalTokens,
      totalWords: s.totalWords,
      totalLines: s.totalLines,
      globCount: s.globCount,
      urlCount: s.urlCount,
      secretCount: s.secretCount,
      conflictCount: s.conflictCount,
      duplicateCount: s.duplicateCount,
      errorCount: s.errorCount,
      warningCount: s.warningCount,
      frontmatter: {
        hasFrontmatter: this.parsed.frontmatter.hasFrontmatter,
        description: this.parsed.frontmatter.description,
        globs: this.parsed.frontmatter.globs,
        alwaysApply: this.parsed.frontmatter.alwaysApply,
        entries: this.parsed.frontmatter.entries,
      },
      urls: this.parsed.urls.slice(0, 200),
      findings: this.parsed.findings.slice(0, 300),
    };
  }

  totalCount() {
    return this.parsed.sections.length;
  }

  count() {
    return this.filtered.length;
  }

  setFilter(f) {
    const text = f && typeof f.text === 'string' ? f.text.trim().toLowerCase() : '';
    const status = f && typeof f.status === 'string' ? f.status.trim() : '';
    this.filter = { text, status };
    this.filtered = this.parsed.sections.filter((sec) => {
      if (status === 'error' && sec.status !== 'error') return false;
      if (status === 'warning' && sec.status !== 'warning') return false;
      if (status === 'ok' && sec.status !== 'ok') return false;
      if (status === 'secrets' && sec.secretCount === 0) return false;
      if (text) {
        const hay = `${sec.title} ${sec.body}`.toLowerCase();
        if (!hay.includes(text)) return false;
      }
      return true;
    });
    return this.filtered.length;
  }

  rows(from, limit) {
    const start = Math.max(0, Number(from) || 0);
    const n = Math.max(1, Math.min(500, Number(limit) || 100));
    return this.filtered.slice(start, start + n).map((sec) => ({
      index: sec.index,
      title: sec.title,
      level: sec.level,
      startLine: sec.startLine,
      endLine: sec.endLine,
      directiveCount: sec.directiveCount,
      tokens: sec.tokens,
      secretCount: sec.secretCount,
      conflictCount: sec.conflictCount,
      duplicateCount: sec.duplicateCount,
      status: sec.status,
    }));
  }

  detail(index) {
    const sec = this.parsed.sections.find((x) => x.index === index) || this.parsed.sections[0] || null;
    if (!sec) return null;
    return {
      index: sec.index,
      title: sec.title,
      level: sec.level,
      startLine: sec.startLine,
      endLine: sec.endLine,
      lineCount: sec.lineCount,
      wordCount: sec.wordCount,
      tokens: sec.tokens,
      directiveCount: sec.directiveCount,
      secretCount: sec.secretCount,
      conflictCount: sec.conflictCount,
      duplicateCount: sec.duplicateCount,
      status: sec.status,
      findings: sec.findings,
      body: sec.body,
    };
  }
}

module.exports = { RulesViewModel };
