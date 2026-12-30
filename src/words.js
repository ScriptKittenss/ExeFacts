// Everything the report can say. {by} is the tool that packed the file.
export const ANSWERS = {
  stop: { title: 'Don’t run this file', say: n => `${n} strong warning ${n === 1 ? 'sign' : 'signs'}. Normal programs almost never have ${n === 1 ? 'this' : 'these'}. They are clues, not proof.` },
  careful: { title: 'Be careful with this file', say: () => 'It has something that some normal programs have, and harmful ones too. Run it only if you trust who made it and where you got it.' },
  blind: { title: 'Can’t see inside this file', say: () => 'Treat it as unknown. Run it only if you trust who made it and where you got it.' },
  none: { title: 'No warning signs found', say: () => 'That does not mean it is safe. Something can be missed, so run it only if you trust who made it and where you got it.' },
};

export const BLIND = {
  packed: 'It was packed with {by}, which hides the real code. Some games and paid programs do this, and so does malware.',
  scrambled: 'Its {by} code was scrambled on purpose so that nobody can read it.',
  installer: 'This is an installer ({by}). The real program is packed inside, and only the wrapper can be read.',
  attached: 'A closed {by} archive is attached to it, and the real program is in there.',
  cut: 'A part of this file is missing, so the download probably stopped halfway. Download it again.',
  hidden: 'Most of this file is packed or encrypted data that can’t be read.',
};

export const PROBLEMS = {
  empty: 'This file is empty. The download probably failed.',
  zip: 'This is a ZIP or a similar archive. Take the .exe out first, without running it, then check that.',
  type: 'This is not a Windows program. Only .exe files can be checked for now.',
  broken: 'This .exe is damaged or built in a strange way, and it could not be read. Don’t run it.',
  big: 'This file is over 700 MB, which is too big to check here.',
  memory: 'This device could not open the file. It may be too big for the memory that is free.',
};

export const LEVELS = { stop: 'Strong sign', careful: 'Weaker sign', info: 'Common' };
export const MADE = { normal: 'Windows program', dotnet: '.NET program', python: 'Python program (PyInstaller)' };


export const COMMAND_ANSWERS = {
  stop: { title: 'Don’t run this command', say: n => `${n} strong warning ${n === 1 ? 'sign' : 'signs'}. Normal install guides almost never have ${n === 1 ? 'this' : 'these'}.` },
  careful: { title: 'Be careful with this command', say: () => 'Real install guides do this too, and so do harmful commands. Run it only if you went looking for this program and the address belongs to its maker.' },
  blind: { title: 'Can’t read all of this command', say: () => 'A part of it is written in code that could not be opened, so nobody can tell you what it does. Don’t run it unless you know who wrote it and why.' },
  strange: { title: 'This command is not known here', say: () => 'It runs something that this page knows nothing about, so it can’t tell you what would happen. Check that you copied a command, and all of it.' },
  none: { title: 'No warning signs found', say: () => 'That does not mean it is safe. Something can be missed, so run it only if you know what it is for.' },
};
