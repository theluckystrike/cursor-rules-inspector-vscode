/* global acquireVsCodeApi */
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const app = document.getElementById('app');

  let state = {
    name: '',
    summary: null,
    pageSize: 100,
    page: 0,
    total: 0,
    rows: [],
    selected: null,
    tab: 'sections',
    req: 0,
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function post(msg) {
    state.req += 1;
    vscode.postMessage({ ...msg, req: state.req });
  }

  function fmtSize(n) {
    if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${n} B`;
  }

  function renderShell() {
    const s = state.summary;
    const errChip = s.errorCount > 0 ? `<span class="chip bad"><b>Errors:</b> ${s.errorCount}</span>` : '<span class="chip"><b>Checks:</b> OK</span>';
    const warnChip = s.warningCount > 0 ? `<span class="chip warn"><b>Warnings:</b> ${s.warningCount}</span>` : '';
    const secChip = s.secretCount > 0 ? `<span class="chip bad"><b>Secrets:</b> ${s.secretCount}</span>` : '';

    app.innerHTML = `
      <div class="top">
        <div class="title">
          <span class="name">${esc(state.name)}</span>
          <span class="kind">${esc(s.format)} · ${fmtSize(s.fileSize)} · 100% offline</span>
        </div>
        <div class="summary">
          <span class="chip"><b>Sections:</b> ${s.sectionCount}</span>
          <span class="chip"><b>Directives:</b> ${s.directiveCount}</span>
          <span class="chip"><b>Est. Tokens:</b> ~${s.totalTokens}</span>
          <span class="chip"><b>Globs:</b> ${s.globCount}</span>
          ${secChip}${errChip}${warnChip}
        </div>
        <div class="toolbar">
          <input id="q" type="search" placeholder="Filter sections by heading or rule text..." />
          <select id="statusFilter">
            <option value="">All statuses</option>
            <option value="error">Has errors / conflicts</option>
            <option value="warning">Has warnings / duplicates</option>
            <option value="secrets">Has secrets</option>
            <option value="ok">Clean</option>
          </select>
          <button id="filterBtn" type="button">Filter</button>
          <span class="sep"></span>
          <div id="protools"></div>
        </div>
        <div class="tabs">
          <button class="tab on" data-tab="sections" type="button">Rule Sections (${s.sectionCount})</button>
          <button class="tab" data-tab="frontmatter" type="button">Frontmatter &amp; Globs (${s.frontmatter.entries.length})</button>
          <button class="tab" data-tab="findings" type="button">Findings &amp; Conflicts (${s.errorCount + s.warningCount})</button>
        </div>
        <div id="hint" class="hint"></div>
      </div>
      <div class="main">
        <div id="leftPane" class="tablewrap"></div>
        <div id="detail" class="detail"><p class="muted">Select a rule section to inspect its directives, token budget and findings.</p></div>
      </div>
      <div class="pager">
        <button id="prev" type="button">Prev</button>
        <span id="pageInfo"></span>
        <button id="next" type="button">Next</button>
      </div>
    `;

    const q = document.getElementById('q');
    const stSel = document.getElementById('statusFilter');
    const runFilter = () => {
      state.page = 0;
      post({ type: 'filter', filter: { text: q.value, status: stSel.value } });
    };
    document.getElementById('filterBtn').addEventListener('click', runFilter);
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') runFilter(); });
    stSel.addEventListener('change', runFilter);

    document.querySelectorAll('.tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach((b) => b.classList.remove('on'));
        btn.classList.add('on');
        state.tab = btn.dataset.tab;
        renderPane();
      });
    });

    document.getElementById('prev').addEventListener('click', () => {
      if (state.page > 0) { state.page -= 1; loadPage(); }
    });
    document.getElementById('next').addEventListener('click', () => {
      if ((state.page + 1) * state.pageSize < state.total) { state.page += 1; loadPage(); }
    });
  }

  function loadPage() {
    post({ type: 'page', from: state.page * state.pageSize, n: state.pageSize });
  }

  function renderPane() {
    const left = document.getElementById('leftPane');
    const pager = document.querySelector('.pager');
    const s = state.summary;

    if (state.tab === 'frontmatter') {
      pager.style.display = 'none';
      const fm = s.frontmatter;
      const rows = (fm.entries || []).map((e) => `<tr>
        <td class="num">${e.line}</td>
        <td><code>${esc(e.key)}</code></td>
        <td><code>${esc(Array.isArray(e.value) ? e.value.join(', ') : e.value)}</code></td>
      </tr>`).join('');
      const urlRows = (s.urls || []).map((u) => `<tr>
        <td class="num">${u.line}</td>
        <td>${esc(u.section)}</td>
        <td class="${u.insecure ? 'bad' : 'ok'}">${u.insecure ? 'HTTP (insecure)' : 'HTTPS'}</td>
        <td><code>${esc(u.url)}</code></td>
      </tr>`).join('');
      left.innerHTML = `
        <table id="grid"><thead><tr><th class="num">Line</th><th>Frontmatter Key</th><th>Value</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="3" class="muted">No YAML frontmatter block in this file.</td></tr>'}</tbody></table>
        ${urlRows ? `<div style="padding:10px 8px 4px;font-weight:600;">Referenced URLs (${s.urls.length})</div><table id="grid"><thead><tr><th class="num">Line</th><th>Section</th><th>Scheme</th><th>URL</th></tr></thead><tbody>${urlRows}</tbody></table>` : ''}
      `;
      return;
    }

    if (state.tab === 'findings') {
      pager.style.display = 'none';
      const fRows = (s.findings || []).map((f) => `<tr>
        <td class="${f.severity === 'error' ? 'bad' : ''}">${esc(f.severity.toUpperCase())}</td>
        <td>${esc(f.category)}</td>
        <td>${esc(f.section)}</td>
        <td class="num">${f.line}</td>
        <td>${esc(f.finding)}</td>
      </tr>`).join('');
      left.innerHTML = fRows
        ? `<table id="grid"><thead><tr><th>Severity</th><th>Category</th><th>Section</th><th class="num">Line</th><th>Finding</th></tr></thead><tbody>${fRows}</tbody></table>`
        : '<p class="muted" style="padding:12px;">All AI rule checks passed without conflicts, duplicates or secret warnings.</p>';
      return;
    }

    pager.style.display = 'flex';
    const body = state.rows.map((r) => {
      const sel = state.selected === r.index ? ' class="sel"' : '';
      const cBadge = r.conflictCount ? `<span class="badge-mismatch">CONFLICT (${r.conflictCount})</span>` : '';
      const sBadge = r.secretCount ? `<span class="badge-mismatch">SECRET (${r.secretCount})</span>` : '';
      const dBadge = r.duplicateCount ? `<span class="badge-muted">DUP (${r.duplicateCount})</span>` : '';
      const statusCls = r.status === 'error' ? 'bad' : (r.status === 'ok' ? 'ok' : '');
      return `<tr data-idx="${r.index}"${sel}>
        <td class="num">${r.index}</td>
        <td><strong>${esc(r.title)}</strong>${cBadge}${sBadge}${dBadge}</td>
        <td class="num">L${r.startLine}-${r.endLine}</td>
        <td class="num">${r.directiveCount}</td>
        <td class="num">~${r.tokens}</td>
        <td class="${statusCls}">${esc(r.status.toUpperCase())}</td>
      </tr>`;
    }).join('');
    left.innerHTML = `<table id="grid">
      <thead><tr><th class="num">#</th><th>Section</th><th class="num">Lines</th><th class="num">Directives</th><th class="num">Est. Tokens</th><th>Status</th></tr></thead>
      <tbody>${body || '<tr><td colspan="6" class="muted">No matching rule sections.</td></tr>'}</tbody>
    </table>`;

    left.querySelectorAll('tbody tr[data-idx]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const idx = Number(tr.dataset.idx);
        state.selected = idx;
        left.querySelectorAll('tbody tr').forEach((row) => row.classList.toggle('sel', Number(row.dataset.idx) === idx));
        post({ type: 'detail', index: idx });
      });
    });

    const pages = Math.max(1, Math.ceil(state.total / state.pageSize));
    document.getElementById('pageInfo').textContent = `Page ${state.page + 1} of ${pages} (${state.total} sections)`;
    document.getElementById('prev').disabled = state.page <= 0;
    document.getElementById('next').disabled = (state.page + 1) * state.pageSize >= state.total;
  }

  function renderDetail(d) {
    const el = document.getElementById('detail');
    if (!d) {
      el.innerHTML = '<p class="muted">No section selected.</p>';
      return;
    }
    const pairs = [
      ['Section', d.title],
      ['Lines', `L${d.startLine} - L${d.endLine} (${d.lineCount} lines)`],
      ['Directives', String(d.directiveCount)],
      ['Words', String(d.wordCount)],
      ['Est. Tokens', `~${d.tokens}`],
      ['Status', d.status.toUpperCase()],
    ];
    const rows = pairs.map(([k, v]) => `<tr><td><strong>${esc(k)}</strong></td><td><code>${esc(v)}</code></td></tr>`).join('');
    const fItems = (d.findings || []).map((f) => `<li class="${f.severity === 'error' ? 'bad' : ''}"><strong>[${esc(f.severity.toUpperCase())}] ${esc(f.category)}:</strong> ${esc(f.finding)}</li>`).join('');
    el.innerHTML = `
      <div class="dhead"><strong>#${d.index}: ${esc(d.title)}</strong><span class="muted">~${d.tokens} tokens</span></div>
      <table class="splits"><thead><tr><th>Field</th><th>Value</th></tr></thead><tbody>${rows}</tbody></table>
      ${fItems ? `<div class="attr-head"><strong>Findings (${d.findings.length})</strong></div><ul class="findings-list">${fItems}</ul>` : ''}
      <div class="attr-head"><strong>Section Rules</strong></div>
      <pre class="attr-json">${esc(d.body || '(empty section)')}</pre>
    `;
  }

  window.addEventListener('message', (ev) => {
    const m = ev.data;
    if (!m || typeof m !== 'object') return;
    switch (m.type) {
      case 'init':
        if (m.error) {
          app.innerHTML = `<div class="error"><strong>Could not open ${esc(m.name)}</strong><p>${esc(m.error)}</p></div>`;
          return;
        }
        state.name = m.name;
        state.summary = m.summary;
        state.pageSize = m.pageSize || 100;
        state.page = 0;
        renderShell();
        loadPage();
        return;
      case 'pageResult':
        state.total = m.total;
        state.rows = m.rows || [];
        renderPane();
        if (state.rows.length && state.selected == null) {
          state.selected = state.rows[0].index;
          post({ type: 'detail', index: state.selected });
        }
        return;
      case 'filterResult':
        state.total = m.count;
        document.getElementById('hint').textContent = m.count < m.total ? `Showing ${m.count} of ${m.total} sections.` : '';
        loadPage();
        return;
      case 'detailResult':
        renderDetail(m.detail);
        return;
      case 'zovoAlso': {
        const anchor = m.anchor && document.getElementById(m.anchor);
        if (anchor && m.html) {
          const old = document.querySelector('.zovo-also');
          if (old) old.remove();
          anchor.insertAdjacentHTML('afterend', m.html);
        }
        return;
      }
      case 'hint':
        if (document.getElementById('hint')) document.getElementById('hint').textContent = m.text || '';
        return;
      default:
    }
  });

  post({ type: 'ready' });
})();
