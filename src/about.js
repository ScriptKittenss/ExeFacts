// Reads what a program says about itself: its name, its maker, its icon, its signature and the tools that made it.
// All of this can be faked, so none of it changes the answer of the report. How the tools are found by their words is in rules/tools.
import { cutEnding, isType } from './file-types.js';
import { indexOf, latin1, zText } from './reader.js';

const wordsAt = b => new DataView(b.buffer, b.byteOffset, b.byteLength);
const u16text = b => new TextDecoder('utf-16le').decode(b);
/** Text from a file, made fit to show: one line, not too long, and without hidden marks that turn it around. */
export const clean = (s, max = 200) => {
  const t = String(s || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufffd]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
};

/** Goes through all places where a text is, up to a limit. */
export function* each(b, text, from = 0, most = 20000) {
  for (let at = from; most-- > 0;) {
    const i = indexOf(b.subarray(at), text);
    if (i < 0) return;
    yield at + i;
    at += i + text.length;
  }
}

// ---- resources: the version, the icon and the form for Windows
/** Lists the resources of a program: [{ type, name, at, size }]. type and name are a number or a text. */
export function resources(b, exe) {
  const [rva, all] = exe.dir(2), top = rva && all ? exe.where(rva) : -1, list = [], v = wordsAt(b);
  if (top < 0) return list;
  let left = 60000;
  const label = n => {
    if (!(n & 0x80000000)) return n;
    const at = top + (n & 0x7fffffff), size = v.getUint16(at, true);
    return u16text(b.subarray(at + 2, at + 2 + Math.min(size, 200) * 2));
  };
  const walk = (at, path) => {
    const count = v.getUint16(at + 12, true) + v.getUint16(at + 14, true);
    for (let i = 0; i < count && left-- > 0; i++) {
      const row = at + 16 + i * 8, next = v.getUint32(row + 4, true), place = top + (next & 0x7fffffff), here = [...path, label(v.getUint32(row, true))];
      if (next & 0x80000000) { if (here.length < 3) walk(place, here); continue; }
      const from = exe.where(v.getUint32(place, true)), size = v.getUint32(place + 4, true);
      if (from >= 0 && from + size <= b.length) list.push({ type: here[0], name: here[1], at: from, size });
    }
  };
  try { walk(top, []); } catch { /* a damaged list: what was read so far still counts */ }
  return list;
}

/** The texts that the maker wrote into the program, like CompanyName */
export function versionTexts(b, list) {
  const r = list.find(r => r.type === 16), out = {};
  if (!r) return out;
  const part = b.subarray(r.at, r.at + r.size), v = wordsAt(part), even = n => (n + 3) & ~3;
  const block = (at, end, deep) => {
    while (at + 6 <= end) {
      const size = v.getUint16(at, true), count = v.getUint16(at + 2, true), isText = v.getUint16(at + 4, true);
      if (size < 6) return;
      const stop = Math.min(at + size, end);
      let i = at + 6, key = '';
      for (; i + 1 < stop && v.getUint16(i, true); i += 2) key += String.fromCharCode(v.getUint16(i, true));
      i = even(i + 2);
      if (deep === 3) {
        // The length is in letters, but some tools write it in bytes, so it goes to the end of the text
        let to = i; while (to + 1 < stop && v.getUint16(to, true)) to += 2;
        if (isText || count) out[key] ??= clean(u16text(part.subarray(i, to)));
      } else if (deep || key === 'VS_VERSION_INFO') block(deep ? i : even(i + count), stop, deep + 1);
      at = even(at + size);
    }
  };
  try { block(0, part.length, 0); } catch { /* damaged */ }
  return out;
}

/** The icon as { type, bytes }, or null. The page shows it as a picture and nothing else. */
export function iconOf(b, list) {
  try {
    const group = list.find(r => r.type === 14);
    if (!group || group.size < 20) return null;
    const v = wordsAt(b.subarray(group.at, group.at + group.size)), all = [];
    for (let i = 0; i < Math.min(v.getUint16(4, true), 60) && 20 + i * 14 <= group.size; i++) {
      const at = 6 + i * 14, id = v.getUint16(at + 12, true), r = list.find(r => r.type === 3 && r.name === id);
      if (r) all.push({ w: v.getUint8(at) || 256, h: v.getUint8(at + 1) || 256, bits: v.getUint16(at + 6, true), head: b.subarray(group.at + at, group.at + at + 12), data: b.subarray(r.at, r.at + r.size) });
    }
    const fine = all.filter(i => i.data.length > 40 && i.data.length < 400000 && i.w === i.h && (!isPng(i.data) || wordsAt(i.data).getUint32(16) <= 512 && wordsAt(i.data).getUint32(20) <= 512));
    // The smallest one that is still sharp, with the most colours
    fine.sort((x, y) => (x.w < 48) - (y.w < 48) || (x.w < 48 ? y.w - x.w : x.w - y.w) || y.bits - x.bits);
    const best = fine[0];
    if (!best) return null;
    if (isPng(best.data)) return { type: 'image/png', bytes: best.data.slice() };
    const ico = new Uint8Array(22 + best.data.length); // an .ico file with one picture
    ico.set([0, 0, 1, 0, 1, 0]); ico.set(best.head, 6);
    wordsAt(ico).setUint32(14, best.data.length, true); wordsAt(ico).setUint32(18, 22, true);
    ico.set(best.data, 22);
    return { type: 'image/x-icon', bytes: ico };
  } catch { return null; }
}
const isPng = d => d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e && d[3] === 0x47;

// ---- the signature. Only the names and dates in it are read. Whether it is real is not checked here.
const node = (b, at) => { // one piece of ASN.1: a kind, a length and what is in it
  let size = b[at + 1], from = at + 2;
  if (size & 0x80) { let n = size & 0x7f; if (!n || n > 4) throw new Error('length'); size = 0; while (n--) size = size * 256 + b[from++]; }
  if (from + size > b.length) throw new Error('too long');
  return { kind: b[at], from, end: from + size, all: b.subarray(at, from + size), in: b.subarray(from, from + size) };
};
const parts = n => { const out = []; for (let at = 0; at < n.in.length && out.length < 500;) { const x = node(n.in, at); out.push(x); at = x.end; } return out; };
const hexOf = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const OID = { name: '550403', org: '55040a', country: '550406', signedAt: '2a864886f70d010905', stamp: '2b060104018237030301', counter: '2a864886f70d010906' };
const textIn = n => clean(n.kind === 0x1e ? new TextDecoder('utf-16be').decode(n.in) : new TextDecoder(n.kind === 0x14 ? 'latin1' : 'utf-8').decode(n.in), 120);
const namesIn = n => { const out = {}; for (const set of parts(n)) for (const pair of parts(set)) { const [id, value] = parts(pair); out[hexOf(id.in)] ??= textIn(value); } return out; };
const dateIn = n => {
  const m = (n.kind === 0x17 ? /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?/ : /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?/).exec(latin1(n.in));
  if (!m || (n.kind !== 0x17 && n.kind !== 0x18)) return 0;
  const y = m[1].length === 4 ? +m[1] : +m[1] + (+m[1] < 50 ? 2000 : 1900);
  return Date.UTC(y, m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
};
function signedData(n) {
  const [, , , ...rest] = parts(n), certs = rest.find(x => x.kind === 0xa0), signers = rest.findLast(x => x.kind === 0x31);
  return { certs: certs ? parts(certs) : [], signer: signers && parts(signers)[0] };
}

/** { by, issuer, own, date } from the signature, or null. own: it was not given out by anyone else. date: when, says the stamp. */
export function signerOf(b, exe) {
  const [at, size] = exe.signature;
  if (!size || at + size > b.length || size < 16) return null;
  try {
    const whole = node(b.subarray(at + 8, at + size), 0), data = parts(parts(whole)[1])[0], { certs, signer } = signedData(data);
    const [, who, , ...more] = parts(signer), [issuer, serial] = parts(who);
    for (const c of certs) {
      const top = parts(parts(c)[0]), i = top[0].kind === 0xa0 ? 1 : 0;
      if (hexOf(top[i].in) !== hexOf(serial.in) || hexOf(top[i + 2].all) !== hexOf(issuer.all)) continue;
      const subject = namesIn(top[i + 4]), from = namesIn(top[i + 2]);
      let date = 0;
      for (const list of more.filter(x => x.kind === 0xa1 || x.kind === 0xa0).reverse()) for (const a of parts(list)) {
        const [id, set] = parts(a), kind = hexOf(id.in);
        if (date) break;
        try {
          if (kind === OID.stamp) { // a box in a box: the time is in the text that was signed
            const content = parts(parts(parts(node(set.in, 0))[1])[0])[2], text = node(parts(parts(content)[1])[0].all, 0);
            date = dateIn(parts(node(text.in, 0)).find(x => x.kind === 0x18));
          } else if (kind === OID.counter) {
            const own = parts(parts(set)[0]).find(x => x.kind === 0xa0);
            for (const x of parts(own)) { const [k, v] = parts(x); if (hexOf(k.in) === OID.signedAt) date = dateIn(parts(v)[0]); }
          } else if (kind === OID.signedAt) date = dateIn(parts(set)[0]);
        } catch { /* a stamp of another kind */ }
      }
      return { by: subject[OID.name] || subject[OID.org] || '', org: subject[OID.org] || '', issuer: from[OID.name] || from[OID.org] || '', own: hexOf(top[i + 2].all) === hexOf(top[i + 4].all), date };
    }
  } catch { /* damaged, or of a kind that is not known here */ }
  return { by: '', org: '', issuer: '', own: false, date: 0 };
}

// ---- what the tools leave in every program they make
const VISUAL_STUDIO = [[14.5, 'Visual Studio 2026'], [14.3, 'Visual Studio 2022'], [14.2, 'Visual Studio 2019'], [14.1, 'Visual Studio 2017'], [14, 'Visual Studio 2015'], [12, 'Visual Studio 2013'],
  [11, 'Visual Studio 2012'], [10, 'Visual Studio 2010'], [9, 'Visual Studio 2008'], [8, 'Visual Studio 2005'], [7.1, 'Visual Studio 2003'], [7, 'Visual Studio 2002'], [6, 'Visual Studio 6']];
const visualStudio = (major, minor) => VISUAL_STUDIO.find(([v]) => major + minor / 100 >= v && major < 15)?.[1];

/** The dates, the name of the project file and the linker, from the headers and the notes for debuggers */
export function headerFacts(b, exe) {
  const v = wordsAt(b), pe = v.getUint32(0x3c, true), opt = pe + 24, out = { stamp: v.getUint32(pe + 8, true), linker: [b[opt + 2], b[opt + 3]], console: v.getUint16(opt + 68, true) === 3, driver: v.getUint16(opt + 68, true) === 1,
    windows: [v.getUint16(opt + 48, true), v.getUint16(opt + 50, true)], pdb: '', repeat: false };
  try {
    const [rva, size] = exe.dir(6), at = exe.where(rva);
    for (let i = at; rva && at >= 0 && i + 28 <= Math.min(at + size, at + 28 * 20, b.length); i += 28) {
      const kind = v.getUint32(i + 12, true), n = v.getUint32(i + 16, true), place = v.getUint32(i + 24, true);
      if (kind === 16) out.repeat = true;
      if (kind === 2 && !out.pdb && zText(b, place, 4) === 'RSDS') { let end = place + 24; while (end < place + n && b[end]) end++; out.pdb = clean(new TextDecoder().decode(b.subarray(place + 24, end)), 260); }
    }
  } catch { /* damaged */ }
  // Microsoft's linker writes a hidden list of its tools between the old header and the new one
  const end = 0x40 + indexOf(b.subarray(0x40, Math.min(pe, 4096)), 'Rich');
  out.rich = end >= 0x40;
  out.others = 0; // the parts that another compiler made. Rust has one of its own, so a Rust program always has some.
  if (out.rich) for (let at = end - 8, key = v.getUint32(end + 4, true); at >= 0x40 && v.getUint32(at, true) !== (key ^ 0x536e6144) >>> 0; at -= 8) if (((v.getUint32(at, true) ^ key) >>> 0) === 0) out.others += (v.getUint32(at + 4, true) ^ key) >>> 0;
  if (out.rich && visualStudio(...out.linker)) out.studio = visualStudio(...out.linker);
  return out;
}

/** What Go writes into every program: { version, path, module, libs: [{ name, version }], from, when } */
export function goInfo(b, exe) {
  for (const at of each(b, '\xff Go buildinf:', 0, 50)) {
    try {
      const wide = b[at + 14], flags = b[at + 15];
      let i = at + 32;
      const v = wordsAt(b), far = place => exe.where((wide === 8 ? v.getUint32(place, true) + v.getUint32(place + 4, true) * 2 ** 32 : v.getUint32(place, true)) - exe.base);
      // Before Go 1.18 it was a list of places
      const old = place => { const spot = far(place), from = far(spot), n = v.getUint32(spot + wide, true); if (spot < 0 || from < 0 || n > 1e6) throw new Error('place'); return new TextDecoder().decode(b.subarray(from, from + n)); };
      const text = () => { if (!(flags & 2)) return old(at + (i++ === at + 32 ? 16 : 16 + wide)); let n = 0, k = 0; for (;;) { const c = b[i++]; n += (c & 127) * 2 ** k; if (!(c & 128)) break; if ((k += 7) > 28) throw new Error('length'); } const s = new TextDecoder().decode(b.subarray(i, i + n)); i += n; return s; };
      const first = text(), version = clean(first.replace(/^(go|devel )/, ''), 60), out = { version, libs: [] };
      if (!/^(go|devel )/.test(first)) continue;
      for (const line of text().slice(16, -16).split('\n')) {
        const [kind, name, ver] = line.split('\t');
        if (kind === 'path') out.path = clean(name);
        if (kind === 'mod') { out.module = clean(name); out.release = ver && ver !== '(devel)' ? clean(ver, 60) : ''; }
        if (kind === 'dep') out.libs.push({ name: clean(name, 100), version: clean(ver, 60) });
        if (kind === 'build' && /^vcs\.time=/.test(name)) out.when = Date.parse(name.slice(9)) || 0;
      }
      return out;
    } catch { /* it only looked like it */ }
  }
  // Some makers cut that part out
  if (indexOf(b, 'runtime: goroutine stack exceeds') < 0) return null;
  for (const at of each(b, 'go1.', 0, 60)) { const m = /^go(1\.\d+(?:\.\d+)?)[^\w.]/.exec(latin1(b.subarray(at, at + 12))); if (m) return { version: m[1], libs: [] }; }
  return { version: '', libs: [] };
}

// Rust's own code calls these functions of Windows, also when the maker cut out all paths and names
const RUST_START = ['SetThreadStackGuarantee', 'NtWriteFile', 'RtlNtStatusToDosError'], RUST_SMALL = ['NtReadFile', 'NtWriteFile', 'RtlNtStatusToDosError', 'WaitOnAddress', 'WakeByAddressSingle'];
const RUST_FILES = ['bcryptprimitives.dll', 'api-ms-win-core-synch-l1-2-0.dll', 'ntdll.dll', 'vcruntime140.dll'];
/** Is the program itself written in Rust, or only a part of it? Returns what shows it: { text, at } */
function rustStart(code, exe) {
  for (const text of ['std\\src\\rt.rs', 'std/src/rt.rs', '\' has overflowed its stack\n']) for (const b of code) { const at = indexOf(b, text); if (at >= 0) return { text: text.trim(), at, sure: /rt\.rs$/.test(text) }; }
  const small = exe.opened.some(o => o.by === 'UPX'), calls = name => exe.calls.has(name) || small && code.some(b => indexOf(b, name) >= 0), all = list => list.every(calls) && { text: list.join(', '), at: exe.calls.get(list[0]) ?? -1 };
  return all(RUST_START) || !code.some(b => indexOf(b, 'panicked at') >= 0) && all(RUST_SMALL) || null; // in its smallest form, Rust leaves out the words for a crash
}

/** What Rust leaves behind: { version, libs }. The libraries come from the paths in its error messages. */
export function rustInfo(b, versions) {
  let hash = '';
  for (const at of each(b, 'rustc/', 0, 400)) { const m = /^rustc[\\/]([0-9a-f]{40})[\\/]/.exec(latin1(b.subarray(at, at + 48))); if (m) { hash = m[1]; break; } }
  if (!hash) return null;
  const libs = new Map(), take = s => { const m = /^[\\/]([a-zA-Z][\w-]*?)-(\d+\.\d+\.\d+[\w.+-]*)[\\/]/.exec(s); if (m) libs.set(m[1] + ' ' + m[2], { name: m[1], version: m[2] }); };
  for (const mark of ['registry\\src', 'registry/src']) for (const at of each(b, mark)) {
    const s = latin1(b.subarray(at + 13, at + 200)), cut = s.search(/[\\/]/);
    if (cut > 0) take(s.slice(cut));
  }
  return { version: versions[hash.slice(0, 8)] || '', libs: [...libs.values()].sort((x, y) => x.name < y.name ? -1 : 1) };
}

/** For .NET programs: which .NET they need, and in which language they were written */
export function netInfo(b, exe) {
  if (!exe.names.has('(.NET)')) return null;
  const m = /\.(NETFramework|NETCoreApp|NETStandard),Version=v(\d+(?:\.\d+)*)/.exec(latin1(b.subarray(Math.max(0, indexOf(b, ',Version=v') - 20), indexOf(b, ',Version=v') + 24)));
  const has = n => exe.names.has(n), any = re => { for (const n of exe.names.keys()) if (re.test(n)) return true; return false; };
  const language = has('FSharpInterfaceDataVersionAttribute') || has('CompilationMappingAttribute') ? 'F#' : any(/^_Closure\$__|^__StaticArrayInitTypeSize$|^\$STATIC\$/) && any(/^_Closure\$__|^\$STATIC\$/) || has('StandardModuleAttribute') || has('MyGroupCollectionAttribute') ? 'Visual Basic'
    : any(/^<Module>\{|^gcroot|^\?A0x/) || has('_CorExeMain2') || has('__CxxDetectRethrow') ? 'C++ for .NET' : any(/^<>c|^<PrivateImplementationDetails>|>[bdg]__\d|>k__BackingField$/) ? 'C#' : '';
  // Old programs only name the .NET that they were made with
  const at = m ? -1 : indexOf(b, 'BSJB'), old = at < 0 ? '' : zText(b, at + 16, 12);
  return m ? { language, kind: m[1], version: m[2] } : { language, kind: has('mscorlib') ? 'NETFramework' : '', version: { v2: '2 or 3', v4: '4', v1: '1' }[old.slice(0, 2)] || '' , old };
}

// ---- putting it together
// The first letters of the number of each Rust release, as Rust writes it into its programs. From the tags of github.com/rust-lang/rust
const RUST = Object.fromEntries('da5f414c:30.0 1433507e:30.1 abe02cef:31.0 b6c32da9:31.1 9fda7c22:32.0 2aa4c46c:33.0 91856ed5:34.0 fc50f328:34.1 6c2484dc:34.2 3c235d56:35.0 a53f9df3:36.0 eae3437d:37.0 625451e3:38.0 4560ea78:39.0 73528e33:40.0 5e1a7998:41.0 f3e1a954:41.1 b8cedc00:42.0 4fb7144e:43.0 8d69840a:43.1 49cae557:44.0 c7087fe0:44.1 5c1f21c3:45.0 c367798c:45.1 d3fb005a:45.2 04488afe:46.0 18bf6b4f:47.0 7eac88ab:48.0 e1884a8e:49.0 cb75ad5d:50.0 2fd73fab:51.0 88f19c6d:52.0 9bc8c42b:52.1 53cb7b09:53.0 a178d032:54.0 c8dfcfe0:55.0 09c42c45:56.0 59eed8a2:56.1 f1edd042:57.0 02072b48:58.0 db9d1b20:58.1 9d1b2106:59.0 7737e0b5:60.0 fe5b13d6:61.0 a8314ef7:62.0 e092d0b6:62.1 4b91a6ea:63.0 a55dd71d:64.0 897e3755:65.0 69f9c33d:66.0 90743e72:66.1 fc594f15:67.0 d5a82bbd:67.1 2c8cc343:68.0 8460ca82:68.1 9eb3afe9:68.2 84c898d6:69.0 90c54180:70.0 8ede3aae:71.0 eb26296b:71.1 5680fa18:72.0 d5c2e9c3:72.1 cc66ad46:73.0 79e9716c:74.0 a28077b2:74.1 82e1608d:75.0 07dca489:76.0 aedd173a:77.0 7cf61ebd:77.1 25ef9e3d:77.2 9b00956e:78.0 129f3b99:79.0 05147895:80.0 3f5fd8dd:80.1 eeb90cda:81.0 f6e511ee:82.0 90b35a62:83.0 9fc6b431:84.0 e71f9a9a:84.1 4d91de4e:85.0 4eb16125:85.1 05f9846f:86.0 17067e9a:87.0 6b00bc38:88.0 29483883:89.0 1159e78c:90.0 f8297e35:91.0 ed61e7d7:91.1 ded5c06c:92.0 254b5960:93.0 01f6ddf7:93.1 4a4ef493:94.0 e408947b:94.1 59807616:95.0 ac68faa2:96.0 31fca3ad:96.1 2d8144b7:97.0 8bab26f4:97.1 88d9e12a:98.0 48a229ce:98.1 b940084d:99.0 58cf8f9c:99.1 0ef1bc38:100.0 20ddd017:100.1 4fe83d83:101.0'.split(' ').map(x => [x.slice(0, 8), '1.' + x.slice(9)]));
const PYTHON_OWN = new Set('abc antigravity argparse array ast asyncio atexit base64 bdb binascii bisect builtins bz2 cProfile calendar cmath cmd code codecs codeop collections colorsys compileall concurrent configparser contextlib contextvars copy copyreg csv ctypes curses dataclasses datetime dbm decimal difflib dis doctest email encodings ensurepip enum errno faulthandler fcntl filecmp fileinput fnmatch fractions ftplib functools gc genericpath getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http idlelib imaplib importlib inspect io ipaddress itertools json keyword linecache locale logging lzma mailbox marshal math mimetypes mmap modulefinder msvcrt multiprocessing netrc nt ntpath nturl2path numbers opcode operator optparse os pathlib pdb pickle pickletools pkgutil platform plistlib poplib posix posixpath pprint profile pstats pty pwd py_compile pyclbr pydoc pydoc_data pyexpat queue quopri random re readline reprlib resource rlcompleter runpy sched secrets select selectors shelve shlex shutil signal site smtplib socket socketserver sqlite3 sre_compile sre_constants sre_parse ssl stat statistics string stringprep struct subprocess symtable sys sysconfig syslog tabnanny tarfile tempfile termios textwrap this threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle turtledemo types typing unicodedata unittest urllib uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xml xmlrpc zipapp zipfile zipimport zlib zoneinfo'.split(' ')); // the parts that every Python has

/** The libraries that a Python program brought along, from the names of the files in it */
function pythonLibs(exe) {
  const libs = new Map();
  for (const l of exe.layers.slice(1)) {
    const top = l.name.split(/[\\/]/)[0].replace(/\.py$/, ''), info = /^([\w.-]+?)-(\d[\w.]*)\.(?:dist|egg)-info/.exec(l.name);
    if (info) libs.set(info[1].toLowerCase().replaceAll('-', '_'), { name: info[1], version: info[2] });
    else if (!l.script && /^[a-zA-Z]\w+$/.test(top) && l.name !== top && !PYTHON_OWN.has(top) && !/^pyi|^encodings$/.test(top) && !libs.has(top.toLowerCase())) libs.set(top.toLowerCase(), { name: top, version: '' });
  }
  return [...libs.values()].sort((x, y) => x.name.toLowerCase() < y.name.toLowerCase() ? -1 : 1);
}

const bare = name => isType(name, 'program', 'programPart', 'archive', 'windowsInstaller') ? cutEnding(name) : name; // without .exe
const letters = s => bare(String(s || '').toLowerCase()).replace(/[^a-z0-9]/g, '').replace(/(setup|installer|install|x64|x86|win64|win32|windows|64bit|32bit|portable)/g, '').replace(/\d+$/, '');
const fileOf = name => name.split(/[\\/›]/).at(-1).trim();
const HELPER = /unins|setup|install|redist|elevate|crash|updat|helper|service|7z|dotnet|webview|python|notif|report|diag|launcher_|squirrel|createdump|msi|register|maintenance|^(node|curl|git|ffmpeg|ffprobe|cmd|java|javaw)$/i;
const NAMELESS = /(^|› )(program|packed part|file) \d+$/, runs = p => !p.exe.library && (isType(p.name, 'program') || NAMELESS.test(p.name) || !/\.\w{1,5}$/.test(p.name) || !p.exe.names.size && isType(p.name, 'programPart'));
/** An installer or a ZIP holds other programs. This picks the one that people most likely mean: { name, exe, sure }, or null */
export function pickApp(exe, fileName) {
  if (exe.made === 'python' || !exe.archive && !exe.opened.some(o => /^(ZIP|7-Zip|CAB|MSI|NSIS|Inno Setup)$/.test(o.by) && o.files)) return null;
  const outer = exe.archive ? {} : versionTexts(exe.layers[0].bytes, resources(exe.layers[0].bytes, exe)), want = [outer.ProductName, fileName.replace(/[-_ v]*\d+[._]\d.*$/, '')].map(letters).filter(n => n.length > 1);
  let best = null;
  for (const p of exe.programs) {
    if (!runs(p) || /unins/i.test(fileOf(p.name))) continue;
    const b = p.exe.layers[0].bytes, v = versionTexts(b, resources(b, p.exe)), file = NAMELESS.test(p.name) ? v.OriginalFilename || v.InternalName || '' : fileOf(p.name), own = [file, v.ProductName].map(letters), deep = p.name.split(/[\\/]/).length;
    const like = Math.max(...want.flatMap(w => own.map((o, i) => !o ? 0 : o === w ? 4 - i : o.length > 2 && (o.startsWith(w) || w.startsWith(o)) ? 2 - i / 2 : 0)), 0);
    const score = like * 100 - (HELPER.test(bare(file)) ? 150 : 0) - deep * 5 + Math.log2(b.length);
    if (!best || score > best.score) best = { name: p.name, exe: p.exe, sure: like >= 1.5, like, score };
  }
  const only = exe.programs.filter(runs).length === 1;
  return best && best.score > 0 && (best.like || only || !exe.full) ? { name: best.name, exe: best.exe, sure: best.sure || only } : null;
}

// Small .NET programs are often only a starter. The real one is the .dll with the same name.
function partner(exe, name, programs) {
  const b = exe.layers[0].bytes, v = versionTexts(b, resources(b, exe));
  const want = [name, v.InternalName, v.OriginalFilename].filter(Boolean).map(n => bare(fileOf(n)).toLowerCase() + '.dll');
  return programs.find(p => want.includes(fileOf(p.name).toLowerCase()) && p.exe.names.size)?.exe;
}

/** How many classes of its own a C++ program names. Microsoft's parts bring a few too, and those don't count. */
function ownClasses(exe) {
  const names = new Set();
  for (const { bytes: b } of exe.layers.filter((l, i) => !i || /the unpacked code$/.test(l.name))) for (const at of each(b, '.?AV', 0, 400)) { const name = zText(b, at, 120); if (/^\.\?AV[\w@?$]+@@$/.test(name) && !/@std@@|type_info/.test(name)) names.add(name); }
  return names.size;
}

/** Reads the parts of a program that the rules in rules/tools need: { go, rust, net, libs, ... }. libs: every library that it names */
export function toolParts(exe, name, programs) {
  const code = exe.layers.filter((l, i) => !i || /the unpacked code$/.test(l.name)).map(l => l.bytes), first = f => { for (const b of code) { const x = f(b); if (x) return x; } return null; };
  const twin = exe.names.size ? null : partner(exe, name, [...exe.programs, ...programs]), net = exe.names.size ? exe : twin;
  const go = first(b => goInfo(b, exe)), start = go || net ? null : rustStart(code, exe), rust = go || net ? null : first(b => rustInfo(b, RUST)) || start && { version: '', libs: [] }, python = exe.python || null;
  if (rust) rust.main = start;
  const libs = new Map();
  for (const l of [...exe.libs.keys(), ...go?.libs.map(l => l.name) || [], ...rust?.libs.map(l => l.name) || [], ...exe.programs.map(p => fileOf(p.name)), ...net ? net.names.keys() : []]) libs.set(l.toLowerCase().replace(/\/v\d+$/, ''), l);
  return { go, rust, python, net: net && netInfo(net.layers[0].bytes, net), libs };
}
/** Which of these library names does the program have? A star at the end means any ending. */
export function hasLib(parts, name) {
  const want = name.toLowerCase(), star = want.indexOf('*');
  if (star < 0) return parts.libs.get(want);
  for (const [l, real] of parts.libs) if (l.startsWith(want.slice(0, star)) && l.endsWith(want.slice(star + 1))) return real;
}

const DAY = 864e5;
/** Everything the report says about one program. tools: what the rules found. role: app, installer or file */
export function describe(exe, name, role, parts, tools, now = Date.now()) {
  const b = exe.layers[0].bytes, list = resources(b, exe), v = versionTexts(b, list), head = headerFacts(b, exe), signer = exe.signed ? signerOf(b, exe) : null;
  const has = kind => tools.filter(t => t.rule.kind === kind), seenText = text => [{ text, at: indexOf(b, text) }];
  const built = [], add = (kind, name, version, says, seen, guess = false) => built.push({ kind, name, version, says, seen, guess });
  const { go, net, python } = parts, engine = has('framework').some(t => /^nodejs|^electron|^bun$/.test(t.rule.id)), rust = engine && !parts.rust?.version && !parts.rust?.libs.length ? null : parts.rust, maker = has('installer')[0], locked = exe.blind && /packed|likely|wrapped|hidden|scrambled/.test(exe.blind.why);
  const from = has('framework').find(t => t.rule.language);
  const starter = /[\\/](apphost|singlefilehost)\.pdb$/.test(head.pdb);
  if (maker) role = role === 'file' ? 'installer' : role;
  if (role !== 'installer' || !maker) {
    if (go) add('language', 'Go', go.version, 'A language from Google. It puts everything into one file.', seenText('Go buildinf:'));
    else if (net) {
      if (net.language) add('language', net.language, '', { 'C#': 'Microsoft’s main language for .NET programs.', 'F#': 'A language for .NET programs.', 'Visual Basic': 'An easy Microsoft language for .NET programs.' }[net.language] || 'C++ that can use .NET.', [{ text: 'Names in the .NET tables', at: -1 }], true);
      add('framework', net.kind === 'NETFramework' ? '.NET Framework' : '.NET', net.version, net.kind === 'NETFramework' ? 'The .NET that is part of Windows.' : 'Microsoft’s set of parts for programs.', net.old ? seenText(net.old) : net.kind ? seenText(`.${net.kind},Version=v${net.version}`) : [{ text: '.NET header', at: -1 }]);
    } else if (python) add('language', 'Python', python, 'An easy script language.', [{ text: 'PyInstaller header', at: -1 }]);
    else if (rust?.main && !engine) add('language', 'Rust', rust.version, 'A newer language for fast programs.', [rust.main], !rust.version && !rust.main.sure || !rust.libs.length && b.length > 3e7);
    else if (has('language').length) for (const t of has('language')) built.push(shown(t));
    else if (from) add('language', from.rule.language, '', `Programs made with ${from.rule.name} are written in it.`, from.seen);
    else if (starter) add('framework', '.NET', '', 'This is only a small starter. The program itself is in a .dll file next to it.', [{ text: head.pdb.split(/[\\/]/).at(-1), at: -1 }]);
    else if (locked) {
      // A locked program still names a few Windows files. This set is the one that Rust's own code needs.
      if (RUST_FILES.every(l => exe.libs.has(l))) add('language', 'Rust', '', 'It loads the same Windows files as Rust programs do. The rest is locked, so this is a clue and not proof.', RUST_FILES.map(l => ({ text: l, at: exe.libs.get(l) })), true);
    } else {
      const dark = exe.unread > 0.25, names = [...exe.libs.keys()], clue = head.rich ? 'Hidden list of Microsoft’s tools' : has('compiler').length ? 'The compiler’s name' : names.find(l => /^(msvc|vcruntime|libstdc|libgcc)/.test(l)) || rust && 'Parts in C++ and Rust';
      const sure = head.rich && (!head.others || head.linker[0] < 14) || // Rust never worked with the older ones
         rust || has('compiler').length && !dark || names.some(l => /^(msvcp\d|libstdc)/.test(l)) || ownClasses(exe) > 2;
      if (clue && sure) add('language', 'C or C++', '', 'The most used languages for Windows programs.', [{ text: clue, at: -1 }], true);
      else if (clue) add('language', 'C, C++ or Rust', '', `Programs in these languages can look the same from outside, and nothing in this one tells which it is.${dark ? ' A big part of it can’t be read here.' : ''}`, [{ text: clue, at: -1 }], true);
    }
    if (rust && !from && !built.some(x => x.name === 'Rust')) add('language', 'Rust', rust.version, 'Only for some parts of it.', seenText('rustc'));
    built.push(...has('framework').map(shown), ...has('engine').map(shown));
    if (built.some(x => x.name === 'C or C++')) {
      if (head.studio) add('compiler', head.studio, '', 'Microsoft’s tool for making programs.', [{ text: `Linker ${head.linker[0]}.${String(head.linker[1]).padStart(2, '0')}`, at: -1 }]);
      else built.push(...has('compiler').slice(0, 1).map(shown));
    }
  } else built.push(...has('installer').map(shown));
  if (exe.opened.some(o => o.by === 'UPX')) add('packer', 'UPX', '', 'Makes programs smaller. It was opened here.', [{ text: 'UPX!', at: indexOf(b, 'UPX!') }]);
  else if (exe.blind && /packed|likely|boxed/.test(exe.blind.why)) add('packer', exe.blind.by, '', 'Locks a program so that nobody can look inside.', [{ text: 'How the file is built', at: -1 }], exe.blind.why === 'likely');
  const libs = go ? { by: 'Go', list: go.libs } : rust?.libs.length ? { by: 'Rust', list: rust.libs } : python ? { by: 'Python', list: pythonLibs(exe) } : null;
  const linkDate = head.stamp * 1000, signedDate = signer?.date || 0;
  const date = head.repeat ? 'same' : !head.stamp ? 'none' : head.stamp === 0x2a425e19 ? 'delphi' : maker && role === 'installer' ? 'tool' : /[\\/](apphost|singlefilehost|comhost)\.pdb$/.test(head.pdb) ? 'tool'
    : linkDate > now + DAY || linkDate < Date.UTC(1993, 0) || signedDate && linkDate > signedDate + 2 * DAY ? 'odd' : 'fine';
  return {
    role, file: name, name: v.ProductName || v.FileDescription || '', what: v.FileDescription || '', version: (v.ProductVersion || v.FileVersion || go?.release || '').replace(/^v(?=\d)/, '').replace(/\+[0-9a-f]{12,}$/, ''), company: v.CompanyName || '', copyright: v.LegalCopyright || '', comments: v.Comments || '',
    first: v.OriginalFilename || v.OriginalFileName || v.InternalName || '', icon: iconOf(b, list), signer, date, built: linkDate, codeDate: go?.when || 0, source: go?.module || go?.path || '', project: /apphost|singlefilehost/.test(head.pdb) ? '' : head.pdb,
    console: head.console, windows: head.windows, linker: head.linker, arch: exe.arch, tools: built, libs, parts: role === 'installer' ? [] : has('library').map(shown), dlls: [...exe.libs.keys()], size: b.length,
  };
}
function shown({ rule, seen, version }) { return { kind: rule.kind, name: rule.name, version: (rule.names?.[version] || version || '') + (version && rule.newer ? ' or newer' : ''), says: rule.says, seen, guess: !!rule.guess }; }
