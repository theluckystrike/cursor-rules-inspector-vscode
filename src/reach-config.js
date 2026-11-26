'use strict';
module.exports = {
  prefix: 'zovoRules',
  triesKey: 'zovoRules.proTrial',
  slot: '#protools',
  tools: [
    { id: 'auditRules', title: 'Audit AI rules for conflicts and token budget', command: 'zovoRules.auditRules' },
    { id: 'diffRuleSets', title: 'Compare two AI rule files', command: 'zovoRules.diffRuleSets' },
    { id: 'exportPromptBundle', title: 'Export normalized Markdown and JSON rules pack', command: 'zovoRules.exportPromptBundle' },
  ],
};
