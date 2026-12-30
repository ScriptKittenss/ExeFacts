// Says what a file is when it is not an .exe, and what to do next.
const TAKE_OUT = 'Take the .exe out first, without running it, then check that.';
const PACKED_KINDS = [ // how the file starts, what it is
  ['7z\xbc\xaf\x27\x1c', 'a 7-Zip archive'], ['Rar!\x1a\x07', 'a RAR archive'], ['MSCF', 'a CAB archive'],
  ['\x1f\x8b', 'a GZIP archive'], ['\xfd7zXZ', 'an XZ archive'], ['BZh', 'a BZIP2 archive'], ['\x28\xb5\x2f\xfd', 'a Zstandard archive'],
];
const HARMLESS = [
  ['%PDF', 'a PDF document'], ['\x89PNG', 'a picture'], ['\xff\xd8\xff', 'a picture'], ['GIF8', 'a picture'], ['BM', 'a picture', /\.bmp$/i], ['\0\0\x01\0', 'an icon'],
  ['ID3', 'a sound'], ['OggS', 'a sound or a video'], ['\x1aE\xdf\xa3', 'a video'], ['RIFF', 'a picture, a sound or a video'],
];
const ZIPS = [ // files that are a ZIP inside
  [/\.(docx|docm|xlsx|xlsm|pptx|pptm)$/i, 'an Office document', 'This page can’t check documents. If it asks you to turn on macros, don’t.'],
  [/\.jar$/i, 'a Java program (.jar)', 'It can do as much as an .exe, but this page can’t read Java yet. Look it up on VirusTotal before you open it.'],
  [/\.(apk|xapk|apks)$/i, 'an Android app', 'It does not run on Windows, and this page can’t check it.'],
  [/\.(msix|msixbundle|appx|appxbundle)$/i, 'a Windows app package', 'This page can’t open it yet. Look it up on VirusTotal before you install it.'],
];
const SCRIPT = /\.(bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|hta|sh|command|py|pyw|reg)$/i;

/** Returns { is, next, script }. script holds the text of a script, which the command box can read. */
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
    const zip = ZIPS.find(([ending]) => ending.test(name));
    return zip ? says(zip[1], zip[2]) : says('a ZIP archive', TAKE_OUT);
  }
  const packed = PACKED_KINDS.find(([mark]) => has(mark));
  if (packed) return says(packed[1], TAKE_OUT);
  if (has('\xd0\xcf\x11\xe0')) return /\.(doc|xls|ppt|dot|xlt)$/i.test(name) ? says(ZIPS[0][1], ZIPS[0][2])
    : says('a Windows installer package (.msi)', 'This page can’t open it yet. Look it up on VirusTotal before you install it.');
  if (has('L\0\0\0\x01\x14\x02\0')) return says('a shortcut', 'A shortcut can start a hidden command. If you downloaded it, or it came in a ZIP or a mail, don’t open it. If you made it yourself, right click it, choose “Open file location”, and drop the .exe you find there.');
  if (/^\s*\[InternetShortcut\]/i.test(start) || /\.url$/i.test(name)) return says('only a shortcut to a web address', 'Games from Steam use these. To check the game, open its folder and drop the .exe from there.');
  if (has('\x7fELF')) return says('a Linux program', 'It does not run on Windows, and this page can’t check it.');
  if (/^(\xcf\xfa\xed\xfe|\xce\xfa\xed\xfe|\xca\xfe\xba\xbe)/.test(start) || /\.(dmg|pkg)$/i.test(name)) return says('a Mac program', 'It does not run on Windows, and this page can’t check it.');
  if (String.fromCharCode(...bytes.subarray(0x8001, 0x8006)) === 'CD001' || /\.(iso|img)$/i.test(name)) return says('a disc image (.iso)', 'Open it with 7-Zip and take the .exe out, without running it. Then check that.');
  if (/^(\xef\xbb\xbf)?\s*(<!doctype html|<html)/i.test(start) && !SCRIPT.test(name)) return says('a web page', /\.html?$/i.test(name) ? 'It is not a program, so there is nothing to check here.' : 'The website sent a page and not the program. Get the file from its maker’s own site.');
  if (SCRIPT.test(name)) {
    const wide = has('\xff\xfe'), text = new TextDecoder(wide ? 'utf-16le' : 'utf-8').decode(bytes.subarray(0, 400000));
    if (!text.includes('\0')) return text.length <= 100000 ? says('a script', 'It is made of commands, so the command checker can read it.', text)
      : says('a very long script', 'It is too long to check here. Don’t run it unless you know who made it.');
  }
  const plain = HARMLESS.find(([mark, , ending]) => has(mark) && (!ending || ending.test(name))) || start.slice(4, 8) === 'ftyp' && [, 'a video'];
  if (plain) return says(plain[1], 'It is not a program, so there is nothing to check here.');
  return says('not a Windows program', 'This page reads .exe and .dll files. If it came inside a download, look for the .exe next to it.');
}
