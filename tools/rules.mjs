// Loads every rule file and stops with a clear message if one is broken.
import { readdirSync, readFileSync } from 'node:fs';
import { checkRule } from '../src/check-rule.js';

/** kind is "files", "commands" or "tools", like the folders in rules. */
export function loadRules(kind = 'files') {
  const folder = new URL(`../rules/${kind}/`, import.meta.url), rules = [], bad = [];
  for (const file of readdirSync(folder).filter(f => !f.startsWith('.')).sort()) {
    const id = file.replace(/\.json$/, ''), where = `rules/${kind}/${file}`;
    if (!file.endsWith('.json')) { bad.push(`${where}: the file name must end with .json`); continue; }
    let rule;
    try { rule = JSON.parse(readFileSync(new URL(file, folder), 'utf8')); } catch (e) {
      bad.push(`${where}: this is not valid JSON. Look for a missing comma or quote. (${e.message})`);
      continue;
    }
    bad.push(...checkRule(id, rule).map(t => `${where}: ${t}`));
    if (({ command: 'commands', tool: 'tools' }[rule?.for] || 'files') !== kind) bad.push(`${where}: rules with "for": "command" go in rules/commands, the ones with "for": "tool" in rules/tools, and the others in rules/files.`);
    rules.push({ id, ...rule });
  }
  if (bad.length) throw new Error('\n' + bad.join('\n'));
  return rules;
}
