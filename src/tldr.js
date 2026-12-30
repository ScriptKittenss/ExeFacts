// What a program is for, in the words of the tldr pages (https://github.com/tldr-pages/tldr, CC BY 4.0, shortened).
// Only for programs that programs.js has no words for. It never changes the answer: a known name says nothing about what a command does.
import { Sink } from './unpack.js';
import { unBrotli } from '../vendor/brotli.js';
import { TLDR_PACKED } from '../vendor/tldr.js';

let list = null; // "name\tsystem" -> text. system: l Linux, m Mac, w Windows, u Linux and Mac, or nothing for all of them

function load() {
  const sink = new Sink(1 << 22);
  unBrotli(Uint8Array.from(atob(TLDR_PACKED), c => c.charCodeAt(0)), sink);
  list = new Map(new TextDecoder().decode(sink.done).split('\n').filter(Boolean).map(line => { const [name, system, text] = line.split('\t'); return [`${name}\t${system}`, text]; }));
}

/** Which system a command is written for: 'w', 'u' (Linux or Mac), or '' if nothing shows it. */
export function systemOf(command) {
  if (/\b[a-z]:\\|%\w+%|\$env:|\.exe\b|\.msi\b|\\\\\w|(?:^|[\n|;&]\s*)(?:powershell|pwsh|cmd|[a-z]+-(?:item|object|content|process|service|webrequest|itemproperty))\b/i.test(command)) return 'w';
  return /(?:^|[\s"'=(])(?:~\/|\.\/|\/(?:usr|etc|bin|opt|var|tmp|home|dev|Users|Applications)\/)|\bsudo\b|\b(?:apt|apt-get|dnf|yum|pacman|brew|chmod|chown)\s/.test(command) ? 'u' : '';
}

/** One line about a program, or ''. first is the first word of the command as it was typed, rest is what comes after it. */
export function whatFor(first, rest, system) {
  const name = first.replace(/^(?:(?:\/usr)?(?:\/local)?\/s?bin|\/opt\/homebrew\/bin)\//, '').replace(/\.exe$/, ''), windows = system === 'w' || /\.exe$/.test(first);
  // A file in another folder can have any name, and code or a sentence can start with any word
  if (!/^[a-z0-9][\w.+-]+$/.test(name) || /^\S|^\s*(?:[=({[<>:,]|=>|-->)/.test(rest) || /[{;,]\s*$/.test(rest) || /^\s+(?:is|are|the|a|an|to|of|and|that|this|you)\s/i.test(rest)) return '';
  if (!list) load();
  const get = s => list.get(`${name}\t${s}`), all = get(''), pc = get('w'), other = get('u') || [get('l') && `On Linux: ${get('l')}`, get('m') && `On a Mac: ${get('m')}`].filter(Boolean).join(' ');
  if (windows) return pc || all || '';
  if (system === 'u') return get('u') || all || other;
  if (pc && (all || other)) return `On Windows: ${pc} ${all ? `On Linux and Mac: ${all}` : other}`;
  return pc ? `On Windows: ${pc}` : get('u') ? `On Linux and Mac: ${get('u')}` : all || other;
}
