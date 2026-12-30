import { checkRule } from './check-rule.js';
import { BUILT_IN, readCommand, showHidden } from './command.js';
import { makeExample, SAMPLE_COMMAND } from './example.js';
import { examine } from './work.js';
import { shownName } from './archive.js';
import { judgeShortcut } from './shortcut.js';
import { ANSWERS, ARCHIVE_ANSWERS, ARCHIVES, BLIND, BUILD_DATES, COMMAND_ANSWERS, FILE_LEVELS, LEVELS, MADE, PROBLEMS, SHORTCUT_ANSWERS, TOOL_KINDS_SAY, WHY_LOCKED, WINDOWS_NAMES, WINDOWS_PARTS } from './words.js';
import { COMMAND_RULES, RULES, TOOL_RULES } from './rules-list.js';

const $ = id => document.getElementById(id);
const rules = [...RULES], commandRules = [...COMMAND_RULES], toolRules = [...TOOL_RULES];
let busy = false;

/** el('p.note', 'text') or el('ul', {}, child, child). Text is always added as text, never as HTML. */
function el(what, ...rest) {
  const [tag, ...classes] = what.split('.');
  const node = document.createElement(tag);
  if (classes.length) node.className = classes.join(' ');
  for (const r of rest.flat(Infinity)) {
    if (r == null || r === false) continue;
    if (r instanceof Node || typeof r !== 'object') node.append(r);
    else for (const [k, v] of Object.entries(r)) k.startsWith('on') ? node.addEventListener(k.slice(2), v) : node.setAttribute(k, v);
  }
  return node;
}

const size = n => n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`;
const hex = n => '0x' + n.toString(16).toUpperCase();
const wait = ms => new Promise(done => setTimeout(done, ms));

// "Report a wrong result" opens the form for what is on the page. Only the kind goes in the address, nothing about the file
const FORMS = 'https://github.com/ScriptKittenss/ExeFacts/issues/new';
const wrongForm = kind => { $('wrong').href = kind ? `${FORMS}?template=wrong-${kind}.yml` : `${FORMS}/choose`; };

// ---- the report
function report(r, name, hash, sample) {
  wrongForm('file');
  const signs = r.found.filter(f => f.rule.level !== 'info'), common = r.found.filter(f => f.rule.level === 'info');
  const { archive, items, about } = r.exe, main = about[0], outer = about.find(a => a.role !== 'app'), built = main?.tools.filter(t => t.kind !== 'compiler').map(t => toolName(t) + (t.guess ? ' (likely)' : '')) || [], worst = items[0] && signs.some(f => f.seen.some(s => s.inside)) ? items[0].name : name;
  const fill = text => text.replace('{what}', ARCHIVES[archive]).replace('{file}', () => shownName(worst));
  // The number of strong signs of the worst file only, because the answer names that file
  const strong = signs.filter(f => f.rule.level === 'stop' && (!archive || worst === name || f.seen.some(s => s.inside === worst || s.inside.startsWith(worst + ' › ')))).length;
  const words = (archive ? ARCHIVE_ANSWERS : ANSWERS)[r.answer], answer = { title: fill(words.title), say: fill(words.say(strong)) };
  const say = b => BLIND[b.why].replace('{by}', b.by), blind = r.blind && say(r.blind);
  const fact = (name, ...value) => el('div', el('dt', name), el('dd', value));
  $('report').replaceChildren(
    verdict(r.answer, signs, common, [
      sample && el('p.sample', 'Sample report for a made-up file'),
      el('h1', { tabindex: '-1' }, answer.title),
      r.answer === 'blind' && el('p', blind),
      r.answer === 'partly' && el('p', notRead(r)),
      el('p', answer.say),
      el('p.file', name),
    ]),
    el('div.wide.columns', el('div.side', el('h2.facts', 'File Facts'), el('dl',
        main?.name && fact(main.role === 'app' ? 'App in it' : 'App', cutText([main.name, !main.name.includes(main.version) && main.version].filter(Boolean).join(' '), 60)),
        built.length > 0 && fact('Built with', cutText(built.slice(0, 3).join(', '), 60)),
        fact('Size', size(r.exe.size)), fact('Type', archive ? `${ARCHIVES[archive][0].toUpperCase()}${ARCHIVES[archive].slice(1)}, ${count(r.exe.files, 'file')}` : `${r.exe.library && r.exe.made === 'normal' ? 'Windows library (.dll)' : MADE[r.exe.made]}, ${r.exe.arch}`),
        !archive && r.exe.opened.length > 0 && fact('Opened inside', insideWords(r)),
        !archive && fact('Signature', !r.exe.signed ? 'None' : outer?.signer?.by ? `Says ${outer.signer.by}. Not verified here` : 'Has one, not verified here'),
        fact('Fingerprint (SHA-256)', hash ? el('code', hash) : sample ? 'None, this is a sample' : 'This browser can’t make one here'),
      ), main && el('a.link', { href: '#about' }, main.role === 'app' ? 'More about the app in it' : 'More about the app')),
      el('div.main-part', items.length > 0 && itemsView(items), ...archive && r.exe.unread < 0.03 ? [] : mapView(r, signs),
      (r.answer === 'stop' || r.answer === 'careful') && (blind || r.partly) && el('p.also-blind', el('strong', 'Part of it can’t be read. '), blind || notRead(r)),
      r.answer !== 'blind' && r.shut.length > 0 && el('section', el('h2', 'Files in it that can’t be read'), el('ul.shut', r.shut.slice(0, 8).map(s => el('li', el('strong', s.name), el('br'), say(s).replace(WHY_LOCKED, '')))),
        r.shut.length > 8 && el('p.note', `And ${r.shut.length - 8} more.`)),
      signs.length > 0 && el('section', el('h2', 'Warning signs'), el('ol.signs', signs.map((f, i) => sign(f, i + 1, wherePart)))),
      common.length > 0 && el('section', el('h2', 'What else it can do'), el('p.note', 'Most normal programs can do these things too.'), el('ul.signs', common.map(f => sign(f, 0, wherePart)))),
      main && aboutView(main, about[1]),
      ),
      hash && el('section.second', el('div', el('h2', 'Get a second opinion'),
        el('p', 'VirusTotal compares a file with the results of many antivirus tools. This opens their site with the fingerprint only, and your file is not uploaded. If they have never seen it, be extra careful.')),
        el('a.button', { href: `https://www.virustotal.com/gui/file/${hash}`, target: '_blank', rel: 'noreferrer noopener' }, 'Look it up on VirusTotal')),
    ),
  );
}

// ---- what the program says about itself, and what it was made with
const toolName = t => t.name + (t.version ? ` ${t.version}` : '');
const cutText = (s, most) => s.length > most ? s.slice(0, most - 1).trimEnd() + '…' : s;
const day = ms => new Date(ms).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function aboutView(a, around) {
  const rows = (...list) => { const shown = list.filter(x => x && x[1]); return shown.length > 0 && el('dl.about-facts', shown.map(([name, value]) => el('div', el('dt', name), el('dd', value)))); };
  const more = (title, ...inside) => el('details.programs', el('summary', el('span.title', title)), inside);
  const date = BUILD_DATES[a.date], sign = a.signer;
  const picture = a.icon && el('img.icon', { alt: '', width: 56, height: 56, src: `data:${a.icon.type};base64,${btoa(Array.from(a.icon.bytes, c => String.fromCharCode(c)).join(''))}`, onerror: e => e.target.remove() });
  const windows = WINDOWS_NAMES[a.windows.join('.')], libs = [...a.libs?.list || []], known = a.dlls.map(d => [d, WINDOWS_PARTS.find(([re]) => re.test(d))?.[1]]), seen = [...a.tools, ...a.parts].flatMap(t => t.seen.map(s => ({ ...s, tool: t })));
  const title = a.role === 'app' ? 'About the app in it' : a.role === 'installer' ? 'About the installer' : a.dll ? 'About this library' : 'About the app';
  const inside = [
    a.role === 'app' && !a.sure && el('p.note', 'There are several programs in it. This one looks like the main one.'),
    el('div.app', picture, el('div', el('h3', a.name || fileName(a.file)), el('p', [a.version && `Version ${a.version}`, a.company].filter(Boolean).join(', ') || 'It does not say who made it.'))),
    el('ul.tools', a.tools.map(t => el('li', el('span.kind', TOOL_KINDS_SAY[t.kind]), el('div', el('strong', toolName(t)), t.guess && el('span.from', 'likely'), el('p', t.says)))),
      !a.tools.length && el('li', el('span.kind', 'Built with'), el('div', el('p', 'Could not tell. It uses a tool that is not known here, or it hides it.')))),
    rows(a.what && a.what !== a.name && ['What it is', a.what],
      ['Signed by', sign ? sign.by ? `${sign.by}${sign.own ? '. It made this signature itself, so nobody checked the name' : `. Name checked by ${sign.issuer || 'an unknown company'}, says the signature`}` : 'It has a signature that can’t be read here' : 'Nobody'],
      sign?.date > 0 && ['Signed on', `${day(sign.date)}, says the signature`], ['Built on', date(day(a.built))], a.codeDate > 0 && ['Its code is from', day(a.codeDate)], ['Copyright', a.copyright]),
    el('p.note', 'The file says this about itself, and all of it can be faked. ', sign?.by ? 'This page does not verify signatures. In Windows, right-click the file and open Properties, then Digital Signatures.' : 'A known name here does not prove who made it.'),
    libs.length + a.parts.length > 0 && more(count(libs.length + a.parts.length, 'library').replace('librarys', 'libraries') + ' in it',
      el('p.note', 'Ready-made parts by other people. A list like this is normal.'),
      longList([...a.parts.map(p => [toolName(p), p.says]), ...libs.map(l => [`${l.name} ${l.version}`.trim(), ''])].map(([name, says]) => el('li', name, says && el('span.note', ` ${says}`))))),
    a.dlls.length > 0 && more(`${count(a.dlls.length, 'file')} it loads from Windows or its own folder`, longList(known.sort((x, y) => !x[1] - !y[1]).map(([d, says]) => el('li', d, says && el('span.note', ` ${says}`))))),
    more('More details, and how this was found',
      rows(['File', a.file], ['First name of the file', a.first !== a.file && a.first], ['Made for', `${a.arch === '?' ? 'an unknown kind of' : a.arch} Windows${windows ? `, ${windows}` : ''}`], ['Opens', a.console ? 'A black text window' : a.role === 'installer' ? '' : 'Normal windows, or nothing you can see'], ['Comment', a.comments],
        ['Code it was made from', a.source], ['Project file on the maker’s PC', a.project], ['Linker', a.linker.map((n, i) => i ? String(n).padStart(2, '0') : n).join('.')]),
      seen.length > 0 && el('table', el('thead', el('tr', ['It is', 'Because of', 'Where'].map(t => el('th', { scope: 'col' }, t)))),
        el('tbody', seen.map(s => el('tr', el('td', toolName(s.tool)), el('td', el('code', s.text)), el('td', s.how === 'lib' ? 'List of libraries' : s.inside ? s.inside : s.at >= 0 ? el('code', hex(s.at)) : 'How it is built')))))),
  ];
  // The installer around an app is one more line to open, so that the page stays short
  return a.around ? more(`${title}${a.tools[0] ? `, made with ${toolName(a.tools[0])}` : ''}`, inside) : el('section.about', { id: 'about' }, el('h2', title), inside, around && aboutView({ ...around, around: true }));
}
// Every line of a list. A long one goes on behind one more line to open, so nothing is hidden without a word
const LIST = 40;
const longList = lines => lines.length <= LIST + 10 ? el('ul', lines) : [el('ul', lines.slice(0, LIST)), el('details.programs', el('summary', el('span.title', `Show the other ${(lines.length - LIST).toLocaleString('en')}`)), el('ul', lines.slice(LIST)))];
const fileName = path => path.split(/[\\/›]/).at(-1).trim();

// The files of an archive that can start something, the worst one first
function itemsView(items) {
  const row = i => el(`li.${i.answer}`, el('span.title', i.name), el('span.level', FILE_LEVELS[i.answer]));
  return el('section.items', el('h2', 'What can run in it'), el('ul', items.slice(0, 12).map(row)),
    items.length > 12 && el('details.programs', el('summary', el('span.title', `${items.length - 12} more`)), longList(items.slice(12, 300).map(row))),
    items.length > 300 && el('p.note', `And ${(items.length - 300).toLocaleString('en')} more.`));
}

const percent = share => share >= 1 ? '100%' : `${Math.min(99, Math.max(1, Math.round(share * 100)))}%`;
const count = (n, what) => `${n.toLocaleString('en')} ${what}${n === 1 ? '' : 's'}`;

function notRead(r) {
  if (r.exe.full) return 'It holds more than this page can open here, so only a part was read.';
  if (r.exe.unread > 1 / 3) return `About ${percent(r.exe.unread)} of it is packed or locked in a way that can’t be opened here.`;
  return `${count(r.shut.length, r.exe.archive ? 'file' : 'program')} inside it can’t be read.`;
}

// "NSIS and 7-Zip: 12 programs and 430 other files"
function insideWords(r) {
  const boxes = [...new Set(r.exe.opened.filter(o => o.files).map(o => o.by))], files = r.exe.opened.reduce((n, o) => n + o.files, 0), programs = r.exe.programs.length;
  const names = boxes.length > 1 ? `${boxes.slice(0, -1).join(', ')} and ${boxes.at(-1)}` : boxes[0], others = Math.max(0, files - programs);
  return boxes.length ? `${names}: ${[programs && count(programs, 'program'), others && count(others, programs ? 'other file' : 'file')].filter(Boolean).join(' and ')}` : 'Nothing could be opened';
}

// The coloured band on top: the answer, and how many signs there are.
function verdict(answer, signs, common, words) {
  const tally = (n, what) => el('div', el('b', n), el('span', what));
  const kind = (level, what) => { const n = signs.filter(f => f.rule.level === level).length; return tally(n, n === 1 ? what : what + 's'); };
  return el(`div.verdict.${answer}`, el('div.wide', el('div', words),
    el('div.tally', kind('stop', 'Strong sign'), kind('careful', 'Weaker sign'), tally(common.length, common.length === 1 ? 'Common ability' : 'Common abilities'))));
}

const wherePart = s => s.inside ? s.inside : s.at >= 0 ? el('code', hex(s.at)) : 'File name';

function sign({ rule, seen }, number, where, source = 'Found in the file') {
  return el(`li.${rule.level}`, el('details', number > 0 && { id: `sign-${number}` },
    el('summary', number > 0 && el('span.number', number), el('span.title', rule.title), number > 0 && el('span.level', LEVELS[rule.level])),
    el('div.more', el('p', rule.why), el('p', el('strong', 'Is that normal? '), rule.expected?.what ? `Here, yes. It was found in ${rule.expected.what}.` : rule.normal),
      el('table', el('thead', el('tr', el('th', { scope: 'col' }, source), el('th', { scope: 'col' }, 'Where'))),
        el('tbody', seen.slice(0, 8).map(s => el('tr', el('td', el('code', s.text)), el('td', where(s)))))),
    ),
  ));
}

// ---- the report on a command
function commandReport(r, sample, file) {
  wrongForm(file ? 'file' : 'command');
  const signs = r.found.filter(f => f.rule.level !== 'info'), common = r.found.filter(f => f.rule.level === 'info');
  const answer = (file ? SHORTCUT_ANSWERS : COMMAND_ANSWERS)[r.answer !== 'blind' || r.blind ? r.answer : r.described ? 'described' : 'strange'];
  const where = s => s.layer < 0 ? 'The shortcut' : s.layer ? `Hidden part ${s.layer}` : 'Main command';
  const list = (f, i) => sign(f, i, where, 'Found in the command');
  const ran = r.found.some(f => f.rule.id === 'download-and-run' || f.rule.id === 'hidden-window' || f.rule.id === 'runs-a-web-page');
  $('report').replaceChildren(
    verdict(r.answer, signs, common, [
      sample && el('p.sample', 'Sample report for a made-up command'),
      file && el('p.sample', 'A shortcut that starts a command'),
      el('h1', { tabindex: '-1' }, answer.title),
      el('p', answer.say(signs.filter(f => f.rule.level === 'stop').length)),
      signs.some(f => f.rule.id === 'fake-human-check') && el('p', 'No real website asks you to run a command to prove that you are human.'),
      file && el('p.file', file.name),
    ]),
    el('div.wide.columns', el('div.main-part',
      signs.length > 0 && el('section', el('h2', 'Warning signs'), el('ol.signs', signs.map((f, i) => list(f, i + 1)))),
      el('section', el('h2', 'What it does, step by step'),
        r.layers.map((l, i) => [
          i > 0 && el('h3.hidden-part', `Hidden part ${i}`), i > 0 && el('p.note', `${l.how}. This is what was inside.`),
          (l.parts.length > 1 || showHidden(l.text) !== l.parts[0]?.text) && el('pre.command', { tabindex: '0', 'aria-label': i ? `Hidden part ${i}` : 'The command' }, showHidden(l.text)),
          el('ol.parts', l.parts.map(p => { const li = el('li', el('code', p.text.length > 160 ? p.text.slice(0, 157) + '...' : p.text), el('p', p.says, p.tldr && el('span.from', 'tldr'))); li.style.setProperty('--depth', p.depth); return li; })),
        ]).flat(),
        r.layers.some(l => l.parts.some(p => p.tldr)) && el('p.note', 'Lines marked tldr come from the ', el('a', { href: 'https://github.com/tldr-pages/tldr', target: '_blank', rel: 'noreferrer noopener' }, 'tldr pages'), ', written by many people (CC BY 4.0, shortened). They say what a program with that name is for, not what this command does, and they don’t change the answer above.'),
        ran && el('p', el('strong', 'It brings in more code. '), 'What that code does can’t be checked here, because this page does not open web addresses.'),
        r.unknown.length > 0 && el('p', el('strong', 'Not known here: '), r.unknown.slice(0, 6).join(', ') + '. This page can’t say what that does.'),
      ),
      common.length > 0 && el('section', el('h2', 'What else it does'), el('p.note', 'Many normal commands do these things too.'), el('ul.signs', common.map(f => list(f, 0)))),
      ),
      r.answer === 'stop' && el('div.side.urgent', el('h2', 'If you already ran it'), el('ol.steps',
        el('li', 'Turn off the internet on that computer.'),
        el('li', 'From another device, change your passwords, starting with your email. Sign out of all other devices there.'),
        el('li', 'Run a full scan with your antivirus. The only way to be sure is to set the computer up again from scratch.'))),
      r.hosts.length > 0 && !sample && el('section.second', el('div', el('h2', 'Look up the address'),
        el('p', 'VirusTotal shows what others found about a web address. This opens their page about it, and your command is not sent.')),
        el('div.hosts', r.hosts.slice(0, 4).map(h => el('a.button', { href: `https://www.virustotal.com/gui/domain/${encodeURIComponent(h)}`, target: '_blank', rel: 'noreferrer noopener' }, h)))),
    ),
  );
}

async function check(text, sample, file) {
  if (busy) return;
  const box = $('command-problem');
  box.hidden = true;
  const trouble = !text.trim() ? 'Paste a command first.' : text.length > 100000 ? 'This is too long to be one command. Paste only the part you were told to run.'
    : /^\s*https?:\/\/\S+\s*$/i.test(text) ? 'This is a web address, not a command. Opening it is not checked here.' : '';
  if (trouble) { box.textContent = trouble; box.hidden = false; $('command').focus(); return; }
  let result;
  try { result = await readCommand(text, commandRules); } catch { box.textContent = 'This command could not be read. Treat it as unknown, and don’t run it.'; box.hidden = false; return; }
  commandReport(file ? judgeShortcut(result, file.hides) : result, sample, file);
  show('report');
  $('report').querySelector('h1').focus({ preventScroll: true });
}

// The picture of the file: one bar for each piece, from its first byte to its last.
function mapView(r, signs) {
  const { map, size: all } = r.exe;
  const bars = el('div.bars', { 'aria-hidden': 'true' }, map.map(p => {
    const bar = el(p.kind === 'media' ? 'i.media' : p.kind === 'opened' ? 'i.opened' : p.packed ? 'i.packed' : 'i');
    bar.style.height = `${Math.max(3, p.level * 100)}%`;
    return bar;
  }));
  const pins = signs.flatMap((f, i) => {
    const at = Math.max(...f.seen.map(s => s.at));
    return at < 0 ? [] : [{ number: i + 1, level: f.rule.level, title: f.rule.title, x: at / all * 100 }];
  }).sort((a, b) => a.x - b.x);
  const rows = []; // pins that would touch go one row higher
  const row = el('div.pins', pins.map(p => {
    let level = rows.findIndex(last => p.x - last > 9);
    if (level < 0) level = rows.length;
    rows[level] = p.x;
    const pin = el(`button.pin.${p.level}`, { type: 'button', 'aria-label': `Warning sign ${p.number}, ${LEVELS[p.level].toLowerCase()}: ${p.title}`, onclick: () => open(p.number) }, p.number);
    pin.style.left = `${p.x}%`;
    pin.style.setProperty('--row', level);
    return pin;
  }));
  row.style.setProperty('--rows', rows.length);
  const share = f => map.filter(f).length / map.length, opened = share(p => p.kind === 'opened'), media = share(p => p.kind === 'media');
  const packed = r.exe.unread > 1 / 3 ? r.exe.unread : share(p => p.packed && !p.kind); // the same number as in the answer on top
  const key = (kind, share, what) => share > 0 && el('li', el(`i.${kind}`), `${percent(share)} ${what}`);
  return [el('section.map', el('h2', 'Inside the file'), row, bars,
    el('div.scale', el('span', 'Start'), el('span', size(all))),
    opened + media + packed > 0 && el('ul.key', key('opened', opened, 'was packed, and was opened and read'), key('packed', packed, 'is packed or locked, and can’t be read here'), key('media', media, 'is pictures, sound or fonts')),
    el('p.note', 'Each bar is a piece of the file. Taller bars hold denser data.', opened + media + packed === 0 && ' No packed pieces were seen.',
      pins.length > 0 && ' The numbers show where the warning signs are.'),
    !r.exe.archive && r.exe.programs.length > 0 && el('details.programs', el('summary', el('span.title', count(r.exe.programs.length, 'program') + ' found inside')),
      longList(r.exe.programs.slice(0, 200).map(p => el('li', p.name, p.blind && el('strong', ' (can’t be read)')))), r.exe.programs.length > 200 && el('p.note', `And ${r.exe.programs.length - 200} more.`)))];
}

function open(number) {
  const box = $(`sign-${number}`);
  box.open = true;
  box.querySelector('summary').focus({ preventScroll: true });
  box.scrollIntoView({ block: 'center' });
}

// ---- reading a file
function show(view) {
  document.body.dataset.view = view;
  if (view !== 'report') wrongForm('');
  if (view !== 'start') for (const v of document.querySelectorAll('video')) v.pause();
  scrollTo({ top: 0, behavior: 'instant' });
}

function problem(...content) {
  busy = false;
  show('start');
  $('problem').replaceChildren(...content.filter(Boolean));
  $('problem').hidden = false;
}

let stopWork = null; // ends the check that is running

/** Runs examine from work.js in a worker made from this page's own script. It has the same lock as the page: no connections. */
function inWorker(job, say) {
  return new Promise((done, fail) => {
    const code = document.querySelector('script[type=module]').textContent.split('// ==== The page starts here')[0];
    const url = URL.createObjectURL(new Blob([code, `onmessage = async ({ data }) => {
      let last = 0;
      const say = async (share, files) => { if (Date.now() - last > 90) { last = Date.now(); postMessage({ share, files }); } };
      try { postMessage({ out: await examine(data, say) }); } catch (e) { postMessage({ failed: String(e) }); }
    };`], { type: 'text/javascript' }));
    const worker = new Worker(url), end = () => { worker.terminate(); URL.revokeObjectURL(url); };
    let started = false;
    stopWork = () => { end(); done(null); };
    worker.onmessage = ({ data }) => {
      started = true;
      if (data.out) { end(); done(data.out); } else if (data.failed) { end(); fail(new Error(data.failed)); } else say(data.share, data.files);
    };
    worker.onerror = () => { end(); started ? done({ trouble: 'memory' }) : fail(new Error('no worker')); };
    worker.postMessage(job);
  });
}

// The same without a worker, for browsers that don't allow one here
async function inPage(job, say) {
  let stopped = false;
  stopWork = () => { stopped = true; };
  try {
    return await examine(job, async (share, files) => { say(share, files); await wait(0); if (stopped) throw Object.assign(new Error('stopped'), { stopped }); });
  } catch (e) { if (e.stopped) return null; throw e; }
}

async function look(name, data, sample) {
  const bar = $('progress'), started = Date.now();
  bar.value = 0;
  $('reading').textContent = `Reading ${name}`;
  $('so-far').textContent = '';
  show('busy');
  $('cancel').focus({ preventScroll: true });
  const say = (share, files) => {
    if (share === null) bar.removeAttribute('value'); else bar.value = share;
    const now = `${share === null ? 'Opening what is packed inside' : 'Checking'} ${name}`;
    if ($('reading').textContent !== now) $('reading').textContent = now;
    $('so-far').textContent = share === null ? `${count(files, 'part')} looked at so far` : `${Math.round(share * 100)}% checked`;
  };
  // Phones have less memory, so they open less
  const small = matchMedia('(pointer: coarse)').matches || navigator.deviceMemory < 4;
  const job = { ...data, name, rules, commandRules, tools: toolRules, sample, limits: small ? { out: 192 << 20, ms: 40000 } : navigator.deviceMemory >= 8 ? { out: 768 << 20, ms: 90000 } : {} };
  let result;
  try { result = await inWorker(job, say).catch(() => inPage(job, say)); } catch { result = { trouble: 'odd' }; }
  stopWork = null;
  if (!result) { busy = false; show('start'); document.querySelector('.choose').focus({ preventScroll: true }); return; }
  if (result.trouble) return problem(PROBLEMS[result.trouble]);
  if (result.what) {
    const { is, next, script, hides } = result.what;
    if (hides) { busy = false; show('start'); return check(script, false, { name, hides }); }
    return problem(el('strong', `${name} is ${is}.`), el('p', next),
      script && el('button.button', { type: 'button', onclick: () => { $('problem').hidden = true; $('command').value = script; check(script); } }, 'Check the script'));
  }
  bar.value = 1;
  await wait(350 - (Date.now() - started)); // so that the screen does not flash
  report(result.r, name, result.hash, sample);
  busy = false;
  show('report');
  $('report').querySelector('h1').focus({ preventScroll: true });
}

async function take(file) {
  if (!file || busy) return;
  $('problem').hidden = true;
  if (/\.json$/i.test(file.name)) return tryRule(file);
  if (file.size > 700e6) return problem(PROBLEMS.big);
  busy = true;
  look(file.name, { file }, false);
}

// Rule makers can drop their .json file on the page to check it and try it at once.
async function tryRule(file) {
  const id = file.name.replace(/\.json$/i, '');
  let rule, bad;
  try { rule = JSON.parse(await file.text()); bad = checkRule(id, rule); } catch (e) { bad = [`This is not valid JSON: ${e.message}`]; }
  if (bad.length) return problem(el('strong', 'This rule is not right yet'), el('ul', bad.map(b => el('li', b))));
  const list = rule.for === 'command' ? commandRules : rule.for === 'tool' ? toolRules : rules, old = list.findIndex(r => r.id === id);
  list.splice(old < 0 ? list.length : old, old < 0 ? 0 : 1, { id, ...rule });
  problem(`Rule added until you close this page: ${rule.title || rule.name}`);
}

for (const b of document.querySelectorAll('.choose')) b.addEventListener('click', () => busy || $('file').click());
$('file').addEventListener('change', e => { take(e.target.files[0]); e.target.value = ''; });
for (const id of ['sample', 'peek']) $(id).addEventListener('click', () => { if (!busy) { busy = true; look('free-skins-mod.exe', { bytes: makeExample() }, true); } });
$('check').addEventListener('click', () => check($('command').value));
$('command').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) check($('command').value); });
$('command-sample').addEventListener('click', () => check(SAMPLE_COMMAND, true));
$('cancel').addEventListener('click', () => stopWork?.());
$('back').addEventListener('click', () => { if (!busy) { $('problem').hidden = true; show('start'); } });
$('home').addEventListener('click', () => { if (!busy) { $('problem').hidden = true; show('start'); } });
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('over'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('over'); 
  const folder = e.dataTransfer.items?.[0]?.webkitGetAsEntry?.()?.isDirectory;
  if (folder) return busy || problem(PROBLEMS.folder);
  take(e.dataTransfer.files[0]);
});

// A video is loaded when its play button is pressed, and not before
for (const button of document.querySelectorAll('.play')) button.addEventListener('click', () => {
  const box = button.closest('.video'), video = box.querySelector('video'), trouble = box.querySelector('.problem');
  trouble.hidden = true;
  video.onerror = () => { video.controls = false; button.hidden = false; trouble.hidden = false; };
  for (const other of document.querySelectorAll('video')) if (other !== video) other.pause();
  video.controls = true;
  button.hidden = true;
  if (video.error) video.load();
  video.play().catch(() => {}); // when it can't load, onerror says so
  video.focus({ preventScroll: true });
});

const builtIn = Object.values(BUILT_IN);
for (const level of ['stop', 'careful', 'info']) {
  $(`list-${level}`).append(...rules.filter(r => r.level === level).map(r => el('li', r.title)));
  $(`command-${level}`).append(...[...commandRules, ...builtIn].filter(r => r.level === level).map(r => el('li', r.title)));
}
const inFile = document.querySelectorAll('[id^=list-] li').length, inCommand = document.querySelectorAll('[id^=command-] li').length;
$('file-count').textContent = `${inFile} things`;
$('command-count').textContent = `${inCommand} things`;
$('count').textContent = inFile + inCommand;
// Only the page you open from your own disk carries this lock, so only that one says so.
$('locked').hidden = !document.querySelector('meta[http-equiv="Content-Security-Policy"]');
