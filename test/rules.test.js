'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const {
  estimateTokens,
  parseFrontmatter,
  parseRulesFile,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildPromptBundleMarkdown,
  buildPromptBundleJson,
} = require('../src/rules');
const { RulesViewModel } = require('../src/view');
const { editorHtml, csp } = require('../src/html');

describe('AI Rules & CLAUDE.md parser', () => {
  it('parses .mdc frontmatter globs, description and alwaysApply', () => {
    const md = [
      '---',
      'description: TypeScript guidelines',
      'globs: src/**/*.ts, tests/**/*.ts',
      'alwaysApply: true',
      '---',
      '# Code Style',
      '- Use 2 spaces for indentation.',
    ].join('\n');
    const fm = parseFrontmatter(md);
    assert.equal(fm.hasFrontmatter, true);
    assert.equal(fm.description, 'TypeScript guidelines');
    assert.equal(fm.alwaysApply, true);
    assert.deepEqual(fm.globs, ['src/**/*.ts', 'tests/**/*.ts']);
  });

  it('detects conflicts, duplicate directives, secrets and insecure URLs', () => {
    const sample = [
      '# General',
      '- Always write unit tests for new modules.',
      '- Use 2 spaces for indentation.',
      '- Use single quotes everywhere.',
      '## Legacy',
      '- Always write unit tests for new modules.',
      '- Always use tabs in legacy files.',
      '- Use sk-ant-api03-1234567890abcdef for local testing.',
      '- Docs at http://internal.example.com/docs',
    ].join('\n');
    const parsed = parseRulesFile(sample, 'CLAUDE.md');
    assert.equal(parsed.stats.sectionCount, 2);
    assert.equal(parsed.stats.conflictCount, 1);
    assert.equal(parsed.stats.duplicateCount, 1);
    assert.equal(parsed.stats.secretCount, 1);
    assert.equal(parsed.stats.urlCount, 1);
    assert.ok(parsed.stats.totalTokens > 10);
    assert.ok(parsed.findings.some((f) => f.category === 'Conflict'));
    assert.ok(parsed.findings.some((f) => f.category === 'Duplicate'));
    assert.ok(parsed.findings.some((f) => f.category === 'Secret'));
    assert.ok(parsed.findings.some((f) => f.category === 'URL'));
  });

  it('warns on oversized token budget and missing .mdc frontmatter', () => {
    const big = '# Rules\n' + '- Follow the style guide carefully.\n'.repeat(400);
    const parsed = parseRulesFile(big, 'style.mdc', { tokenWarnThreshold: 500 });
    assert.ok(parsed.findings.some((f) => f.category === 'Token Budget'));
    assert.ok(parsed.findings.some((f) => f.category === 'Frontmatter'));
    assert.ok(estimateTokens(big) > 500);
  });

  it('parses the bundled sample .cursorrules file cleanly', () => {
    const buf = fs.readFileSync(path.join(__dirname, '..', 'samples', '.cursorrules'));
    const parsed = parseRulesFile(buf, '.cursorrules');
    assert.equal(parsed.frontmatter.hasFrontmatter, true);
    assert.equal(parsed.stats.sectionCount, 3);
    assert.ok(parsed.stats.conflictCount >= 1);
    assert.ok(parsed.stats.duplicateCount >= 1);
  });

  it('builds audit, diff and normalized prompt bundle outputs', () => {
    const a = parseRulesFile('# Core\n- Use pnpm.\n- Use pnpm.\n', 'CLAUDE.md');
    const b = parseRulesFile('# Core\n- Use pnpm.\n## Security\n- Never commit secrets.\n', '.cursorrules');
    const audit = buildAuditMarkdown([{ fileName: 'CLAUDE.md', parsed: a }]);
    assert.ok(audit.includes('# AI Rules Conflict & Token Budget Audit'));
    const diff = buildDiffMarkdown('CLAUDE.md', a, '.cursorrules', b);
    assert.ok(diff.includes('| Security | Added |'));
    const bundleMd = buildPromptBundleMarkdown(a, 'CLAUDE.md');
    assert.ok(bundleMd.includes('# Normalized Team Rules Pack (CLAUDE.md)'));
    const bundleJson = JSON.parse(buildPromptBundleJson(a, 'CLAUDE.md'));
    assert.equal(bundleJson.sections[0].directives.length, 1);
  });
});

describe('RulesViewModel and HTML CSP', () => {
  it('filters sections and returns detail payload', () => {
    const parsed = parseRulesFile('# Alpha\n- Use tabs.\n## Beta\n- Use spaces.\n', 'AGENTS.md');
    const vm = new RulesViewModel(parsed, 'AGENTS.md', 64);
    assert.equal(vm.totalCount(), 2);
    assert.equal(vm.setFilter({ text: 'beta' }), 1);
    assert.equal(vm.rows(0, 10).length, 1);
    assert.equal(vm.detail(2).title, 'Beta');
  });

  it('renders strict CSP without unsafe-inline', () => {
    const policy = csp('vscode-webview://x', 'nonce123');
    assert.ok(policy.includes("default-src 'none'"));
    assert.ok(!policy.includes('unsafe-inline'));
    const html = editorHtml({ cspSource: 'vscode-webview://x', script: 'viewer.js', styleUri: 'viewer.css', title: '.cursorrules', nonce: 'nonce123' });
    assert.ok(html.includes('nonce="nonce123"'));
  });
});
