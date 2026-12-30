// Names the tool that locked or packed a program. Section names are the easy way, but these tools can change or remove
// them, so it also looks at how the file is built. It only gives a name. It never tries to open a lock.
// The start codes of ASPack, PECompact and Enigma, and the MPRESS words, follow the rules of Detect It Easy (MIT, see vendor/LICENSES.txt).
import { disorder, latin1 } from './reader.js';

const NAMES = [
  [/^upx\d?/i, 'UPX'], [/^\.?themida|^\.winlice/i, 'Themida'], [/^\.vmp\d?/i, 'VMProtect'],
  [/^\.enigma[12]$/i, 'Enigma Virtual Box'], [/^\.enigma\d?/i, 'Enigma'], [/^\.aspack|^\.adata/i, 'ASPack'], [/^\.mpress\d?/i, 'MPRESS'],
  [/^pec\d|^pecompact/i, 'PECompact'], [/^\.petite/i, 'Petite'], [/^\.nsp\d/i, 'NsPack'],
];
// The first bytes that run. A dot is half a byte that can be anything
const STARTS = [
  ['e84b0100005389e3538b73088b7b10fcb2808a0646880747', 'Themida', true], // 32-bit, true: the section before it must be empty in the file
  ['e88201000041524989e24152498b7210498b7a20fcb2808a', 'Themida', true], // 64-bit
  ['60e803000000e9eb045d4555c3e801000000eb5dbb', 'ASPack'],
  ['b8........5064ff35000000006489250000000033c08908504543', 'PECompact'],
  ['60e8000000005d81ed........81ed........e9', 'Enigma'],
  ['5051525355565741504151415241534154415541564157489c4881ec080000000fae1c24e8000000005d', 'Enigma'],
];
// VMProtect 3 leaves this in the code that it makes, each time with other values at the dots
const VMP = '50f01ffdfd8..7926...b4..c2...07.4.....c.c..f.d2.6..19cbf0.9912.717..3635ca8a.7.0...f.c.d7d7..9e5.1.84e4...24..d45.5.c.04b9e.d.2.15.89..6.784.....d9..1.1.e..03.....446.6...3ec941e.6a..4.5........8.c..8...2...0c8eb.c1.d.4';

const fits = (b, at, code) => {
  if (at < 0 || at + code.length / 2 > b.length) return false;
  for (let i = 0; i < code.length; i++) if (code[i] !== '.' && parseInt(code[i], 16) !== (i & 1 ? b[at + (i >> 1)] & 15 : b[at + (i >> 1)] >> 4)) return false;
  return true;
};

/** Gives { by, maybe } for the tool that locked the program, or null. maybe: only the way it is built points to that tool. */
export function lockOf(b, exe) {
  const s = exe.sections, named = s.map(x => NAMES.find(([re]) => re.test(x.name))).find(Boolean);
  if (named) return { by: named[1] };
  for (const x of s) {
    if (!x.code || !x.size) continue;
    const part = b.subarray(x.at, x.at + x.size);
    for (let i = part.indexOf(0x50); i >= 0; i = part.indexOf(0x50, i + 1)) if (part[i + 1] === 0xf0 && part[i + 2] === 0x1f && fits(part, i, VMP)) return { by: 'VMProtect' };
  }
  if (/^Win(32|64) \.[A-Z]{3}\.\r\n$|^It's \.NET EXE$/.test(latin1(b.subarray(0x2e, 0x3b)))) return { by: 'MPRESS' };
  const at = exe.start, n = s.findIndex(x => x.size && at >= x.at && at < x.at + x.size), before = s[n - 1];
  if (n < 0) return null;
  const start = STARTS.find(([code, , empty]) => fits(b, at, code) && (!empty || before && !before.size && before.vsize > 0x10000));
  if (start) return { by: start[1] };
  // VMProtect again: the program's own sections are empty, then come an empty one for code, a small one, and the one where it starts.
  // With all of the usual sections empty, that is enough. With fewer, the code at the start has to fit too.
  if (n > 2 && (n > 4 && s[0].code || fits(b, at, '68........e8') && dense(b, s[n]) > 7.2) && !before.code && before.size && before.size <= 8192 && !s[n - 2].size && s[n - 2].code && s.slice(0, n - 1).every(x => !x.size)) return { by: 'VMProtect', maybe: true };
  return null;
}

const dense = (b, s) => s.size >= 4096 && s.at + s.size <= b.length ? disorder(b, s.at, Math.min(s.size, 1 << 20)) : 0;

/** Normal programs never start in a part that can be written to. Packed ones do, because they unpack themselves there. */
export function unpacksItself(b, exe) {
  const at = exe.start, home = exe.sections.find(x => x.size && at >= x.at && at < x.at + x.size);
  return !!home && (home.writes || !home.code) && exe.sections.some(x => dense(b, x) > 7 || x.code && !x.size && x.vsize >= 4096 && x.rva < home.rva);
}
