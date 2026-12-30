// Says what is wrong with a rule, in plain words. An empty list means the rule is fine.
const RULE_LEVELS = ['stop', 'careful', 'info'];

export function checkRule(id, rule) {
  const bad = [], command = rule?.for === 'command'; // the other kind is for .exe files
  const isText = x => typeof x === 'string' && x.trim().length > 0;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) bad.push(`The file name "${id}" can only use small letters, numbers and dashes.`);
  if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return [...bad, 'The file must start with { and end with }.'];
  if (rule.for === 'tool') return [...bad, ...checkTool(id, rule)];
  for (const k of Object.keys(rule)) if (!['level', 'title', 'why', 'normal', 'find', ...(command ? ['for', 'example'] : ['expected', 'unless'])].includes(k)) bad.push(`I don't know the word "${k}". Is it a typo?`);
  if (!RULE_LEVELS.includes(rule.level)) bad.push(`"level" must be one of: ${RULE_LEVELS.join(', ')}.`);
  for (const part of ['title', 'why', 'normal']) {
    const t = rule[part];
    if (!isText(t)) { bad.push(`It needs a "${part}".`); continue; }
    if (t.length > (part === 'title' ? 60 : 170)) bad.push(`"${part}" is too long (${t.length} letters). Keep it short.`);
    if (/\b(is|are|100%) safe\b/i.test(t)) bad.push(`"${part}" must never say a file is safe.`);
  }
  if (command && !isText(rule.example)) bad.push('It needs an "example": a made-up command that sets it off.');
  if (command && /https?:\/\/(?!([\w-]+\.)*example\.(com|org|net)\b)/i.test(rule.example || '')) bad.push('"example" can only use the web address example.com, so that nobody opens a bad one.');
  if (!Array.isArray(rule.find) || !rule.find.length) return [...bad, '"find" needs at least one line.'];
  let must = 0;
  rule.find.forEach((line, i) => {
    const say = t => bad.push(`"find" line ${i + 1}: ${t}`);
    if (!line || typeof line !== 'object') return say('must look like { "text": ["..."] }.');
    for (const k of Object.keys(line)) if (!(command ? ['text', 'need'] : ['text', 'exact', 'calls', 'libs', 'need']).includes(k)) say(`I don't know the word "${k}".`);
    const clues = ['text', 'exact', 'calls', 'libs'].flatMap(k => {
      if (line[k] === undefined) return [];
      if (!Array.isArray(line[k]) || !line[k].every(isText)) { say(`"${k}" must be a list of words in quotes.`); return []; }
      return line[k];
    });
    if (!clues.length) say('needs a "text", "calls" or "libs" list with something in it.');
    if (new Set(clues).size !== clues.length) say('has the same clue twice.');
    for (const t of [line.text, line.exact].flatMap(l => Array.isArray(l) ? l : []))
      if (typeof t === 'string') {
        if (t.length < (command ? 2 : 5)) say(`"${t}" is too short. It would match by luck in many files. Use ${command ? 2 : 5} letters or more.`);
        if (/[^\x20-\x7e\n]/.test(t)) say(`"${t}" can only use plain English letters and signs.`);
      }
    const need = line.need ?? 1;
    if (!Number.isInteger(need) || need < 1 || need > clues.length) say(`"need" must be a number from 1 to ${clues.length}.`);
    else must += need;
    if (need > 1 && !command) for (const a of clues) for (const b of clues)
      if (a !== b && b.toLowerCase().includes(a.toLowerCase())) say(`"${b}" already has "${a}" inside it, so one word would count twice. Remove one.`);
  });
  if (rule.unless !== undefined && !command && !(isText(rule.unless) && rule.unless !== id && rule.level === 'careful')) bad.push('"unless" must be the file name of another rule, and only a "careful" rule can have it.');
  if (rule.expected !== undefined && !command) {
    if (rule.level !== 'careful') bad.push('Only a "careful" rule can have "expected".');
    if (!Array.isArray(rule.expected) || !rule.expected.every(e => e && isText(e.what) && e.what.length <= 120 && Array.isArray(e.text) && e.text.length && e.text.every(t => isText(t) && t.length >= 6)))
      bad.push('"expected" must be a list like { "text": ["..."], "what": "..." }, with words of 6 letters or more and a short "what".');
  }
  if (rule.level === 'stop' && !command && must < 2) bad.push('A "stop" rule needs at least 2 clues, because one clue alone is too weak to scare people.');
  return bad;
}

const TOOL_KINDS = ['language', 'framework', 'engine', 'compiler', 'installer', 'library'];

// Rules that say what a program was made with. They never change the answer of the report.
function checkTool(id, rule) {
  const bad = [], isText = x => typeof x === 'string' && x.trim().length > 0;
  for (const k of Object.keys(rule)) if (!['for', 'kind', 'name', 'says', 'find', 'version', 'names', 'unless', 'language', 'guess', 'newer'].includes(k)) bad.push(`I don't know the word "${k}". Is it a typo?`);
  if (!TOOL_KINDS.includes(rule.kind)) bad.push(`"kind" must be one of: ${TOOL_KINDS.join(', ')}.`);
  for (const [part, most] of [['name', 40], ['says', 110]]) {
    if (!isText(rule[part])) bad.push(`It needs a "${part}".`);
    else if (rule[part].length > most) bad.push(`"${part}" is too long (${rule[part].length} letters). Keep it short.`);
    else if (/\bsafe\b/i.test(rule[part])) bad.push(`"${part}" must never say that something is safe.`);
  }
  if (!Array.isArray(rule.find) || !rule.find.length) return [...bad, '"find" needs at least one line.'];
  rule.find.forEach((line, i) => {
    const say = t => bad.push(`"find" line ${i + 1}: ${t}`);
    if (!line || typeof line !== 'object') return say('must look like { "text": ["..."] }.');
    for (const k of Object.keys(line)) if (!['text', 'libs', 'sections', 'need'].includes(k)) say(`I don't know the word "${k}".`);
    const clues = ['text', 'libs', 'sections'].flatMap(k => {
      if (line[k] === undefined) return [];
      if (!Array.isArray(line[k]) || !line[k].every(isText)) { say(`"${k}" must be a list of words in quotes.`); return []; }
      return line[k];
    });
    if (!clues.length) say('needs a "text", "libs" or "sections" list with something in it.');
    for (const t of Array.isArray(line.text) ? line.text : []) if (typeof t === 'string') {
      if (t.length < (rule.version ? 4 : 5)) say(`"${t}" is too short. It would match by luck in many files.`);
      if (/[^\x20-\x7e]/.test(t)) say(`"${t}" can only use plain English letters and signs.`);
    }
    const need = line.need ?? 1;
    if (!Number.isInteger(need) || need < 1 || need > clues.length) say(`"need" must be a number from 1 to ${clues.length}.`);
  });
  if (rule.version !== undefined) try { new RegExp(rule.version); } catch { bad.push('"version" is not a correct pattern.'); }
  if (rule.names !== undefined && (!rule.names || typeof rule.names !== 'object' || !Object.values(rule.names).every(isText))) bad.push('"names" must look like { "35.0": "11" }.');
  if (rule.unless !== undefined && (!Array.isArray(rule.unless) || !rule.unless.every(u => isText(u) && u !== id))) bad.push('"unless" must be a list of file names of other rules.');
  if (rule.language !== undefined && !isText(rule.language)) bad.push('"language" must be a word.');
  for (const k of ['guess', 'newer']) if (rule[k] !== undefined && rule[k] !== true) bad.push(`"${k}" can only be true.`);
  return bad;
}
