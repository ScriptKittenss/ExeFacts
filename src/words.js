// Everything the report can say. {by} is the tool that packed the file.
export const ANSWERS = {
  stop: { title: 'Don’t run this file', say: n => `${n} strong warning ${n === 1 ? 'sign' : 'signs'}. Normal programs almost never have ${n === 1 ? 'this' : 'these'}. ${n === 1 ? 'It is a clue' : 'They are clues'}, not proof.` },
  careful: { title: 'Be careful with this file', say: () => 'It has something that some normal programs have, and harmful ones too. Run it only if you trust who made it and where you got it.' },
  blind: { title: 'Can’t see inside this file', say: () => 'Treat it as unknown. Run it only if you trust who made it and where you got it.' },
  partly: { title: 'Part of this file can’t be read', say: () => 'No warning signs were found in the part that can be read. Treat the rest as unknown, and run it only if you trust who made it and where you got it.' },
  none: { title: 'No warning signs found', say: () => 'That does not mean it is safe. Something can be missed, so run it only if you trust who made it and where you got it.' },
};

// For an archive, like a ZIP. {what} is the kind of archive and {file} the file with the worst answer.
export const ARCHIVE_ANSWERS = {
  stop: { title: 'Don’t run what is in this {what}', say: n => `{file} has ${n} strong warning ${n === 1 ? 'sign' : 'signs'}. Normal files almost never have ${n === 1 ? 'this' : 'these'}. ${n === 1 ? 'It is a clue' : 'They are clues'}, not proof.` },
  careful: { title: 'Be careful with this {what}', say: () => '{file} has something that some normal files have, and harmful ones too. Run it only if you trust who made it and where you got it.' },
  blind: { title: 'Can’t see inside this {what}', say: () => 'Treat it as unknown. Open it only if you trust who made it and where you got it.' },
  partly: { title: 'Part of this {what} can’t be read', say: () => 'No warning signs were found in the part that can be read. Treat the rest as unknown, and run it only if you trust who made it and where you got it.' },
  none: { title: 'No warning signs found', say: () => 'That does not mean it is safe. Something can be missed, so run it only if you trust who made it and where you got it.' },
  empty: { title: 'No Windows program in this {what}', say: () => 'It has no Windows program, script or shortcut, so there is nothing to check here. Files like pictures and documents are not checked.' },
};
export const ARCHIVES = { ZIP: 'ZIP', '7-Zip': '7z file', CAB: 'CAB file', MSI: 'installer' };
export const FILE_LEVELS = { stop: 'Don’t run', careful: 'Be careful', blind: 'Can’t be read', none: 'No warning signs' };

export const WHY_LOCKED = ' Paid programs and games do this to stop copying, and malware does it to hide.';
export const BLIND = {
  packed: 'It is locked with {by}, which hides the real code.' + WHY_LOCKED,
  likely: 'It is probably locked with {by}, which hides the real code.' + WHY_LOCKED,
  boxed: 'Other files are hidden inside it with {by}, and they can’t be read here.' + WHY_LOCKED,
  wrapped: 'Its real code is packed, and only comes out when the program starts.' + WHY_LOCKED,
  scrambled: 'Its {by} code was scrambled on purpose so that nobody can read it.',
  installer: 'This is an installer ({by}). The real program is packed inside in a way that can’t be opened here, so only the wrapper can be read.',
  attached: 'A {by} archive is attached to it that can’t be opened here, and the real program is in there. It may need a password.',
  script: 'The real program is an {by} script, and it is stored in a locked form that can’t be read here.',
  cut: 'A part of this file is missing, so the download probably stopped halfway. Download it again.',
  limit: 'It was not opened, because the limit was reached before it.',
  hidden: 'Most of this file is packed or encrypted data that can’t be read.' + WHY_LOCKED,
  password: 'It needs a password, so this page can’t open it. Harmful files are often sent like this, because virus scanners can’t open them either.',
  locked: 'It is packed in a way that can’t be opened here.',
  broken: 'It could not be read, so it may be damaged.',
  long: 'This script is too long to check here.',
  coded: 'A part of this script is written in code that could not be opened.',
  other: '{by}',
};

export const PROBLEMS = {
  empty: 'This file is empty. The download probably failed.',
  big: 'This file is over 700 MB, which is too big to check here.',
  folder: 'This is a folder. Open it and drop the .exe that is inside.',
  odd: 'Something in this file could not be handled here, so there is no answer. Treat it as unknown.',
  memory: 'This device could not open the file. It may be too big for the memory that is free.',
};

export const LEVELS = { stop: 'Strong sign', careful: 'Weaker sign', info: 'Common' };
export const MADE = { normal: 'Windows program', dotnet: '.NET program', python: 'Python program (PyInstaller)' };

export const COMMAND_ANSWERS = {
  stop: { title: 'Don’t run this command', say: n => `${n} strong warning ${n === 1 ? 'sign' : 'signs'}. Normal install guides almost never have ${n === 1 ? 'this' : 'these'}.` },
  careful: { title: 'Be careful with this command', say: () => 'Real install guides do this too, and so do harmful commands. Run it only if you went looking for this program and the address belongs to its maker.' },
  blind: { title: 'Can’t read all of this command', say: () => 'A part of it is written in code that could not be opened, so nobody can tell you what it does. Don’t run it unless you know who wrote it and why.' },
  strange: { title: 'This command is not known here', say: () => 'It runs something that this page knows nothing about, so it can’t tell you what would happen. Check that you copied a command, and all of it.' },
  described: { title: 'Can’t judge this command', say: () => 'You can see below what the program is for, but this page has no warning signs for it. Run it only if you know who wrote the command and why.' },
  none: { title: 'No warning signs found', say: () => 'That does not mean it is safe. Something can be missed, so run it only if you know what it is for.' },
};

export const SHORTCUT_ANSWERS = {
  stop: { title: 'Don’t open this shortcut', say: n => `${n} strong warning ${n === 1 ? 'sign' : 'signs'}. Normal shortcuts almost never have ${n === 1 ? 'this' : 'these'}.` },
  careful: { title: 'Be careful with this shortcut', say: () => 'It starts a command, not only a program. Open it only if you know who made it and what it is for.' },
  blind: { title: 'Can’t read all of this shortcut', say: () => 'A part of its command is written in code that could not be opened, so nobody can tell you what it does. Don’t open it.' },
  strange: { title: 'This shortcut starts an unknown program', say: () => 'It gives a command to a program that this page knows nothing about. To check the program, drop the .exe itself here.' },
  described: { title: 'Can’t judge this shortcut', say: () => 'You can see below what the program is for, but this page has no warning signs for it. To check the program, drop the .exe itself here.' },
  none: { title: 'No warning signs found', say: () => 'That does not mean it is safe. Open it only if you know what it is for. To check the program that it starts, drop the .exe itself here.' },
};

// ---- the part about the app
export const TOOL_KINDS_SAY = { language: 'Language', framework: 'Made with', engine: 'Game parts', compiler: 'Compiler', installer: 'Installer tool', packer: 'Packed with' };

export const BUILD_DATES = {
  fine: date => `${date}, says the file`,
  odd: date => `The file says ${date}. That can’t be right, so the date is made up`,
  same: () => 'Not in the file. The maker left it out, and many do',
  none: () => 'Not in the file',
  delphi: () => 'Not in the file. Old Delphi tools always write June 19, 1992',
  tool: () => 'Only the date of the tool is in the file, not the date of the app',
};

export const WINDOWS_NAMES = { '5.0': '2000 or newer', '5.1': 'XP or newer', '5.2': 'XP or newer', '6.0': 'Vista or newer', '6.1': '7 or newer', '6.2': '8 or newer', '6.3': '8.1 or newer', '10.0': '10 or newer' };

// What the files of Windows are for
export const WINDOWS_PARTS = [
  [/^(kernel32|ntdll|kernelbase|api-ms-win-core)/, 'The base of Windows'], [/^(user32|win32u)\./, 'Windows, buttons, mouse and keyboard'], [/^(gdi32|gdiplus|msimg32)/, 'Drawing'],
  [/^advapi32\./, 'Registry, services and user rights'], [/^(shell32|shlwapi|shcore)/, 'Files, folders and starting things'], [/^(ole32|oleaut32|combase|oleacc|rpcrt4|olepro32|oledlg)\./, 'Lets programs talk to each other'],
  [/^(ws2_32|wsock32|mswsock)/, 'Network connections'], [/^(wininet|winhttp|urlmon)/, 'Web addresses and downloads'], [/^(iphlpapi|dnsapi|netapi32|wlanapi|dhcpcsvc)/, 'Facts about the network'],
  [/^(crypt32|bcrypt|ncrypt|cryptbase|bcryptprimitives|cryptui|wintrust)/, 'Locking data and checking signatures'], [/^(secur32|sspicli|credui)/, 'Signing in'], [/^(comctl32|comdlg32|uxtheme|dwmapi|usp10)/, 'The look of windows and boxes'],
  [/^(d3d|dxgi|dxva|d2d1|dwrite|dcomp|opengl32|glu32|vulkan)/, 'Graphics, often for games'], [/^(winmm|dsound|xaudio|mmdevapi|avrt|msacm32)/, 'Sound'], [/^(xinput|dinput|hid\.|setupapi|cfgmgr32)/, 'Controllers and other devices'],
  [/^(mf|avicap32|msvfw32|avifil32)/, 'Video and camera'], [/^(imm32|msctf)/, 'Typing in other languages'], [/^(version|imagehlp|dbghelp|psapi)\./, 'Facts about files and programs'], [/^(userenv|wtsapi32|profapi|powrprof)/, 'Users and power'],
  [/^(vcruntime|msvcp|msvcr|ucrtbase|api-ms-win-crt|concrt|vcomp)/, 'The base of C and C++ programs'], [/^(libstdc|libgcc|libwinpthread|libc\+\+)/, 'The base of C and C++ programs'], [/^mscoree\./, 'Starts .NET'], [/^(winspool)/, 'Printing'], [/^msi\./, 'Installing programs'],
];
