// Says what a file is when it is not an .exe, and what to do next.
import { isType } from './file-types.js';
import { readAddress, readShortcut } from './shortcut.js';

const TAKE_OUT = 'Take the .exe out first, without running it, then check that.';
const PACKED_KINDS = [ // how the file starts, what it is
  ['7z\xbc\xaf\x27\x1c', 'a 7-Zip archive'], ['Rar!\x1a\x07', 'a RAR archive'], ['MSCF', 'a CAB archive'],
  ['\x1f\x8b', 'a GZIP archive'], ['\xfd7zXZ', 'an XZ archive'], ['BZh', 'a BZIP2 archive'], ['\x28\xb5\x2f\xfd', 'a Zstandard archive'],
];
const HARMLESS = [
  ['%PDF', 'a PDF document'], ['\x89PNG', 'a picture'], ['\xff\xd8\xff', 'a picture'], ['GIF8', 'a picture'], ['BM', 'a picture', 'picture'], ['\0\0\x01\0', 'an icon'],
  ['ID3', 'a sound'], ['OggS', 'a sound or a video'], ['\x1aE\xdf\xa3', 'a video'], ['RIFF', 'a picture, a sound or a video'],
];
const ZIPS = [ // file types that are a ZIP inside
  ['office', 'an Office document', 'This page can’t check documents. If it asks you to turn on macros, don’t.'],
  ['macroOffice', 'an Office document that can hold macros', 'This page can’t check documents. If it asks you to turn on macros, don’t.'],
  ['java', 'a Java program (.jar)', 'It can do as much as an .exe, but this page can’t read Java yet. Look it up on VirusTotal before you open it.'],
  ['android', 'an Android app', 'It does not run on Windows, and this page can’t check it.'],
  ['windowsPackage', 'a Windows app package', 'This page can’t open it yet. Look it up on VirusTotal before you install it.'],
];
const isScript = name => isType(name, 'shellScript', 'windowsScript', 'appCode');

const startsWith = (bytes, mark) => [...mark].every((c, i) => bytes[i] === c.charCodeAt(0));

/** Archives that the page can open: gives the kind, or '' for everything else. A document or an app that is a ZIP underneath is not one. */
export function archiveKind(bytes, name) {
  const has = mark => startsWith(bytes, mark);
  if (has('PK\x03\x04') || has('PK\x05\x06')) return ZIPS.some(([type]) => isType(name, type)) ? '' : 'ZIP';
  return has('7z\xbc\xaf\x27\x1c') ? '7-Zip' : has('MSCF') ? 'CAB' : has('\xd0\xcf\x11\xe0') && isType(name, 'windowsInstaller') ? 'MSI' : '';
}

const CLOSED = { // files in an archive that can start something and that this page can't read
  java: 'A Java program. It can do as much as an .exe.', windowsPackage: 'A Windows app package.', disc: 'A disc image. It can hold programs.',
  macroOffice: 'A document that can hold macros. If it asks you to turn them on, don’t.', oldOffice: 'A document that can hold macros. If it asks you to turn them on, don’t.',
};

/** Why a file from an archive can't be checked here, or ''. */
export function closedKind(bytes, name) {
  if (startsWith(bytes, 'Rar!')) return 'A RAR archive. It can hold programs.';
  return CLOSED[Object.keys(CLOSED).find(type => isType(name, type))] || '';
}

/** Returns { is, next, script, hides }. script holds the text of a script or the command of a shortcut, which the command checker can read.
 * hides is only there for a shortcut with a command. */
export function whatIsIt(bytes, name) {
  const start = String.fromCharCode(...bytes.subarray(0, 512)), has = mark => start.startsWith(mark);
  const says = (is, next, script) => ({ is, next, script });
  if (has('MZ')) {
    const at = bytes[0x3c] | bytes[0x3d] << 8 | bytes[0x3e] << 16;
    const kind = String.fromCharCode(...bytes.subarray(at, at + 2));
    if (at && /^(NE|LE|LX)$/.test(kind)) return says('a very old Windows program', 'It was made for Windows 3 or 95. Today’s Windows can’t run it, and this page can’t read it.');
    return says('a damaged .exe, or a very old DOS one', 'It could not be read. Download it again from its maker, and don’t run this one.');
  }
  if (has('PK')) {
    const zip = ZIPS.find(([type]) => isType(name, type));
    return zip ? says(zip[1], zip[2]) : says('a ZIP archive', TAKE_OUT);
  }
  const packed = PACKED_KINDS.find(([mark]) => has(mark));
  if (has('Rar!')) return says('a RAR archive', `This page can’t open RAR yet. ${TAKE_OUT}`);
  if (packed) return says(packed[1], TAKE_OUT);
  if (has('\xd0\xcf\x11\xe0')) return isType(name, 'oldOffice') ? says(ZIPS[0][1], ZIPS[0][2])
    : says('a Windows installer package (.msi)', 'This page can’t open it yet. Look it up on VirusTotal before you install it.');
  if (has('L\0\0\0\x01\x14\x02\0')) {
    const link = readShortcut(bytes);
    if (link?.script) return { ...says('a shortcut that starts a command', '', link.script), hides: link.hides };
    return link?.target ? says('a shortcut', `It only opens ${link.target}, with no hidden command. To check that, drop the file itself here.`)
      : says('a shortcut', 'It could not be read, and a shortcut can start a hidden command. If you downloaded it, or it came in a ZIP or a mail, don’t open it.');
  }
  if (/^(\xef\xbb\xbf)?\s*\[InternetShortcut\]/i.test(start) || isType(name, 'webShortcut')) {
    const to = readAddress(new TextDecoder(has('\xff\xfe') ? 'utf-16le' : 'utf-8').decode(bytes.subarray(0, 20000))), short = to.length > 200 ? to.slice(0, 197) + '...' : to;
    if (/^steam:/i.test(to)) return says('only a shortcut to a Steam game', 'To check the game, open its folder and drop the .exe from there.');
    if (/^https?:/i.test(to)) return says('only a shortcut to a web address', `It opens ${short} in your browser.`);
    return says('a shortcut', to ? `It opens ${short}, which is not a normal web page. Harmful mails use shortcuts like this to start a file from another computer. Don’t open it unless you made it yourself.` : 'It names no address, so it does nothing useful. Don’t open it.');
  }
  if (has('\x7fELF')) return says('a Linux program', 'It does not run on Windows, and this page can’t check it.');
  if (/^(\xcf\xfa\xed\xfe|\xce\xfa\xed\xfe|\xca\xfe\xba\xbe)/.test(start) || isType(name, 'mac')) return says('a Mac program', 'It does not run on Windows, and this page can’t check it.');
  if (String.fromCharCode(...bytes.subarray(0x8001, 0x8006)) === 'CD001' || isType(name, 'disc')) return says('a disc image (.iso)', 'Open it with 7-Zip and take the .exe out, without running it. Then check that.');
  if (/^(\xef\xbb\xbf)?\s*(<!doctype html|<html)/i.test(start) && !isScript(name)) return says('a web page', isType(name, 'webPage') ? 'It is not a program, so there is nothing to check here.' : 'The website sent a page and not the program. Get the file from its maker’s own site.');
  if (isScript(name)) {
    const wide = has('\xff\xfe'), text = new TextDecoder(wide ? 'utf-16le' : 'utf-8').decode(bytes.subarray(0, 400000));
    if (!text.includes('\0')) return text.length <= 100000 ? says('a script', 'It is made of commands, so the command checker can read it.', text)
      : says('a very long script', 'It is too long to check here. Don’t run it unless you know who made it.');
  }
  const plain = HARMLESS.find(([mark, , type]) => has(mark) && (!type || isType(name, type))) || start.slice(4, 8) === 'ftyp' && [, 'a video'];
  if (plain) return says(plain[1], 'It is not a program, so there is nothing to check here.');
  return says('not a Windows program', 'This page reads .exe and .dll files. If it came inside a download, look for the .exe next to it.');
}
