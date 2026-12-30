// Reads Windows shortcut files (.lnk): which program they start, and with which command. Nothing is started.
import { KNOWN } from './command.js';
import { commandName, isType, lastPart } from './file-types.js';


/** Returns { target, script, hides }, or null if it is damaged. target is the program, script is the whole command
 * (empty if it only opens a file), and hides says what the shortcut does to stay unseen. */
export function readShortcut(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), u16 = i => v.getUint16(i, true), u32 = i => v.getUint32(i, true);
  const text = (at, wide, most = 32768) => { // up to the first zero
    let s = '';
    for (let i = at; i + wide < b.length && s.length < most; i += wide + 1) { const c = wide ? u16(i) : b[i]; if (!c) break; s += String.fromCharCode(c); }
    return s;
  };
  try {
    const flags = u32(0x14), wide = flags & 0x80 ? 1 : 0, small = u32(0x3c) === 7, targets = [];
    let at = 76, list = '', info = '';
    if (flags & 1) {
      const end = at + 2 + u16(at);
      for (let i = at + 2; i + 3 < end && u16(i) > 2; i += u16(i)) {
        const size = u16(i), kind = b[i + 2];
        if ((kind & 0x70) === 0x20) list = text(i + 3, 0, 3);
        else if ((kind & 0x70) === 0x30) {
          const more = i + u16(i + size - 2), long = more + 8 < i + size && u32(more + 4) === 0xbeef0004 ? more + ({ 3: 20, 7: 38, 8: 42, 9: 46 }[u16(more + 2)] || 20) : 0;
          list = [list.replace(/\\$/, ''), long && text(long, 1, 260) || text(i + 14, kind & 4 ? 1 : 0, 260)].filter(Boolean).join('\\');
        }
      }
      at = end;
    }
    if (flags & 2) {
      const size = u32(at), head = u32(at + 4), kind = u32(at + 8), end = head >= 0x24 ? text(at + u32(at + 32), 1) : text(at + u32(at + 24), 0);
      if (kind & 1) info = (head >= 0x24 ? text(at + u32(at + 28), 1) : text(at + u32(at + 16), 0)) + end;
      else if (kind & 2) { const net = at + u32(at + 20); info = [text(net + u32(net + 8), 0), end].filter(Boolean).join('\\'); }
      at += size;
    }
    const words = [4, 8, 16, 32, 64].map(flag => {
      if (!(flags & flag)) return '';
      const n = u16(at), from = at + 2;
      at = from + n * (wide + 1);
      if (at > b.length) throw new Error('cut');
      let s = '';
      for (let i = 0; i < n; i++) s += String.fromCharCode(wide ? u16(from + i * 2) : b[from + i]);
      return s;
    });
    const near = words[1], args = words[3];
    for (let size; at + 8 <= b.length && (size = u32(at)) >= 8; at += size)
      if (u32(at + 4) === 0xa0000001 && size >= 0x314) targets.push(text(at + 268, 1, 260) || text(at + 8, 0, 260));
    // Windows tries them in this order. Shortcuts that name different programs are a known trick to show the wrong one.
    for (const t of [list, info, near]) if (t && !targets.some(x => lastPart(x).toLowerCase() === lastPart(t).toLowerCase())) targets.push(t);
    const known = targets.filter(Boolean), hides = [];
    if (!known.length) return { target: '', script: '', hides };
    const asked = args.replace(/\0[\s\S]*$/, '').trim(), talks = known.some(t => KNOWN.has(commandName(lastPart(t)).toLowerCase()));
    if (known.length > 1) hides.push(`It names more than one program: ${known.map(lastPart).join(', ')}`);
    if (args.length > 260 || /\s{20,}|[\r\n]/.test(asked)) hides.push('Windows shows only the start of its command');
    if (small && talks) hides.push('It starts minimized, so you would not see it');
    if (b.length > 100000) hides.push(`It is ${Math.round(b.length / 1000).toLocaleString('en')} KB big. A real shortcut is about 2 KB, so other data is hidden in it`);
    const plain = !asked && !talks && !isType(known[0], 'shellScript', 'windowsScript', 'appCode', 'oddProgram') && !known.some(t => /^\\\\/.test(t));
    return { target: known[0], hides, script: plain && !hides.length ? '' : known.map(t => `${/\s/.test(t) ? `"${t}"` : t} ${asked.replace(/\s+/g, ' ')}`.trim()).join('\n') };
  } catch { return null; }
}

/** Reads the address of a .url file. */
export const readAddress = text => text.match(/^\s*URL\s*=\s*(\S.*?)\s*$/im)?.[1] || '';

const SHORTCUT_RUNS = {
  id: 'shortcut-runs', level: 'stop', title: 'A shortcut that brings in hidden code',
  why: 'A shortcut is made to open a program. This one downloads or unpacks code and runs it, without asking you.', normal: 'Shortcuts for real programs and games do not do this. Sending them in a mail or a ZIP is a common trick.',
};
const SHORTCUT_HIDES = {
  id: 'shortcut-hides', level: 'careful', title: 'The shortcut hides what it does',
  why: 'It is made so that you do not notice the command that it starts.', normal: 'Shortcuts that programs make when you install them do not do this.',
};

const BRINGS_CODE = /^(download-and-run|code-from-odd-place|runs-a-web-page|silent-web-install|written-in-code|hidden-window|odd-loader|odd-download-tool)$/;

/** Adds what is odd for a shortcut to the answer about its command. */
export function judgeShortcut(result, hides) {
  const brings = result.found.filter(f => BRINGS_CODE.test(f.rule.id) && f.rule.level !== 'info'), found = [...result.found];
  if (hides.length) found.splice(found.findLastIndex(f => f.rule.level === 'stop') + 1, 0, { rule: SHORTCUT_HIDES, seen: hides.map(text => ({ text, layer: -1 })) });
  if (brings.length) found.unshift({ rule: SHORTCUT_RUNS, seen: brings.flatMap(f => f.seen).slice(0, 3) });
  return { ...result, found, answer: brings.length ? 'stop' : hides.length && result.answer !== 'stop' && !result.blind ? 'careful' : result.answer };
}
