// Every list of file endings on this page, in one place. A test fails if one is typed anywhere else.
// To add an ending, put it in the group it belongs to. To use a group: isType(name, 'shellScript', 'windowsScript').
export const FILE_TYPES = {
  program: ['exe'],
  oddProgram: ['scr', 'com', 'pif'], // programs too, but few people know that
  programPart: ['dll', 'sys', 'ocx', 'pyd'],

  shellScript: ['bat', 'cmd', 'ps1', 'sh', 'command'], // lines of commands
  windowsScript: ['vbs', 'vbe', 'jse', 'wsf', 'hta', 'reg'], // a double click runs them, or puts them in the registry
  appCode: ['js', 'py', 'pyw', 'ahk', 'lua', 'psm1'], // scripts too, but normal apps hold hundreds of them
  packedCode: ['pyc'], // app code that is no longer text, so nobody can paste it

  shortcut: ['lnk'],
  webShortcut: ['url'],

  picture: ['jpg', 'jpeg', 'png', 'gif', 'bmp'],
  media: ['mp4', 'mp3'],
  document: ['pdf', 'txt'],
  office: ['docx', 'xlsx', 'pptx'],
  macroOffice: ['docm', 'xlsm', 'pptm'], // these can hold macros
  oldOffice: ['doc', 'xls', 'ppt', 'dot', 'xlt'], // so can these
  webPage: ['htm', 'html'],
  archive: ['zip', 'rar'], // no 7z: names like PortableGit.7z.exe are normal

  java: ['jar'],
  android: ['apk', 'xapk', 'apks'],
  windowsInstaller: ['msi', 'msp'],
  windowsPackage: ['msix', 'msixbundle', 'appx', 'appxbundle'],
  mac: ['dmg', 'pkg'],
  disc: ['iso', 'img'],
};
const TYPED_WITHOUT = ['exe', 'cmd', 'bat', 'com']; // Windows finds these when you type only the name. That mixes groups on purpose.

const endingOf = name => name.match(/\.(\w+)\s*$/)?.[1].toLowerCase() || '';

/** Is this the name of a file of one of these types? The types are the names of the groups above. */
export const isType = (name, ...types) => types.some(t => FILE_TYPES[t].includes(endingOf(name)));

/** The name without its ending. */
export const cutEnding = name => name.replace(/\.\w+\s*$/, '');

/** "powershell.exe" and "powershell" are the same command. */
export const commandName = name => TYPED_WITHOUT.includes(endingOf(name)) ? cutEnding(name) : name;

/** The file name at the end of a path. Nothing if the path ends in a folder. */
export const lastPart = path => path.split(/[\\/]/).pop();
