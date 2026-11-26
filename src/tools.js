'use strict';
// Pro tools for AI Rules & CLAUDE.md Inspector:
//   1. auditRules: Offline Markdown conflict & token-budget audit across one file or a folder.
//   2. diffRuleSets: Two-file AI rules comparator in Markdown.
//   3. exportPromptBundle: Non-destructive normalized Markdown + JSON team rules pack export.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const {
  parseRulesFile,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildPromptBundleMarkdown,
  buildPromptBundleJson,
} = require('./rules');

const RULES_FILE_RE = /^(\.cursorrules|.*\.mdc|CLAUDE\.md|AGENTS\.md|copilot-instructions\.md)$/i;
const RULES_FILTERS = { 'AI Rules Files': ['mdc', 'md', 'cursorrules', 'txt'] };

function uniquePath(targetPath) {
  if (!fs.existsSync(targetPath)) return targetPath;
  const dir = path.dirname(targetPath);
  const ext = path.extname(targetPath);
  const base = path.basename(targetPath, ext);
  for (let i = 1; i < 10000; i += 1) {
    const cand = path.join(dir, `${base}-${i}${ext}`);
    if (!fs.existsSync(cand)) return cand;
  }
  return path.join(dir, `${base}-${Date.now()}${ext}`);
}

async function resolveTargetUri(uri, provider, openLabel = 'Select AI rules file') {
  if (uri && uri.scheme) return uri;
  if (provider && provider.active && provider.active.uri) return provider.active.uri;
  const ed = vscode.window.activeTextEditor;
  if (ed && ed.document && RULES_FILE_RE.test(path.basename(ed.document.uri.fsPath || ed.document.uri.path))) {
    return ed.document.uri;
  }
  const picked = await vscode.window.showOpenDialog({
    canSelectMany: false,
    filters: RULES_FILTERS,
    openLabel,
  });
  return picked && picked[0] ? picked[0] : null;
}

function listRulesFilesInDir(dirPath, maxDepth = 4) {
  const out = [];
  function walk(dir, depth) {
    if (depth > maxDepth) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const full = path.join(dir, e.name);
      if (e.isFile() && RULES_FILE_RE.test(e.name)) out.push(full);
      else if (e.isDirectory() && depth < maxDepth) walk(full, depth + 1);
    }
  }
  walk(dirPath, 0);
  return out.sort();
}

function createTools({ provider, pro, reach }) {
  async function auditRules(uri, opts = {}) {
    if (!(await pro.allowed('auditRules', opts))) return undefined;
    const target = await resolveTargetUri(uri, provider);
    if (!target) return undefined;

    const targetPath = target.fsPath;
    const isDir = target.scheme === 'file' && fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory();
    const files = isDir ? listRulesFilesInDir(targetPath) : [targetPath];
    if (!files.length) {
      vscode.window.showInformationMessage('No AI rule files were found in this folder.');
      return undefined;
    }

    const entries = [];
    for (const f of files) {
      const buf = f === targetPath && target.scheme !== 'file'
        ? Buffer.from(await vscode.workspace.fs.readFile(target))
        : fs.readFileSync(f);
      entries.push({ fileName: path.basename(f), parsed: parseRulesFile(buf, path.basename(f)) });
    }
    const md = buildAuditMarkdown(entries);
    const doc = await vscode.workspace.openTextDocument({ content: md, language: 'markdown' });
    await vscode.window.showTextDocument(doc, { preview: false });
    await pro.produced('auditRules');
    if (reach) reach.refresh();
    return { files: files.length, markdown: md };
  }

  async function diffRuleSets(uri, opts = {}) {
    if (!(await pro.allowed('diffRuleSets', opts))) return undefined;
    const left = await resolveTargetUri(uri, provider, 'Select baseline AI rules file');
    if (!left) return undefined;

    let right = opts.compareUri || null;
    if (!right) {
      const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: RULES_FILTERS,
        openLabel: 'Select second AI rules file to compare',
      });
      right = picked && picked[0] ? picked[0] : null;
    }
    if (!right) return undefined;

    const leftBuf = Buffer.from(await vscode.workspace.fs.readFile(left));
    const rightBuf = Buffer.from(await vscode.workspace.fs.readFile(right));
    const leftName = path.basename(left.fsPath || left.path);
    const rightName = path.basename(right.fsPath || right.path);
    const md = buildDiffMarkdown(
      leftName,
      parseRulesFile(leftBuf, leftName),
      rightName,
      parseRulesFile(rightBuf, rightName),
    );
    const doc = await vscode.workspace.openTextDocument({ content: md, language: 'markdown' });
    await vscode.window.showTextDocument(doc, { preview: false });
    await pro.produced('diffRuleSets');
    if (reach) reach.refresh();
    return { markdown: md };
  }

  async function exportPromptBundle(uri, opts = {}) {
    if (!(await pro.allowed('exportPromptBundle', opts))) return undefined;
    const target = await resolveTargetUri(uri, provider);
    if (!target) return undefined;

    const targetPath = target.fsPath;
    const bytes = await vscode.workspace.fs.readFile(target);
    const baseName = path.basename(targetPath);
    const parsed = parseRulesFile(Buffer.from(bytes), baseName);
    const stemRaw = baseName.replace(/\.(md|mdc)$/i, '').replace(/^\./, '') || 'rules';
    const defaultOut = uniquePath(path.join(path.dirname(targetPath), `${stemRaw}.bundle.md`));
    const saveUri = opts.outPath
      ? vscode.Uri.file(uniquePath(opts.outPath))
      : await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(defaultOut),
        filters: { 'Markdown Rules Pack': ['md'] },
        saveLabel: 'Save normalized team rules pack',
      });
    if (!saveUri) return undefined;

    const mdPath = uniquePath(saveUri.fsPath);
    const dir = path.dirname(mdPath);
    const stem = path.basename(mdPath, '.md').replace(/\.bundle$/i, '');
    const jsonPath = uniquePath(path.join(dir, `${stem}.bundle.json`));

    fs.writeFileSync(mdPath, buildPromptBundleMarkdown(parsed, baseName), 'utf8');
    fs.writeFileSync(jsonPath, buildPromptBundleJson(parsed, baseName), 'utf8');

    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(mdPath));
    await vscode.window.showTextDocument(doc, { preview: false });
    await pro.produced('exportPromptBundle');
    if (reach) reach.refresh();
    return { files: [mdPath, jsonPath], sections: parsed.stats.sectionCount };
  }

  return { auditRules, diffRuleSets, exportPromptBundle };
}

module.exports = { createTools, uniquePath, listRulesFilesInDir };
