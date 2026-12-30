# Add a rule

One rule is one small file. You can make one in Notepad. There are three kinds:

- `rules/files`: a warning sign or an ability of a program
- `rules/commands`: the same for a pasted command
- `rules/tools`: a tool that programs are [made with](#a-rule-for-a-tool), like Unity or Electron. These are the easiest to start with, because they never change the answer.

1. Copy a rule that is close to your idea.
2. Give it a new name with small letters and dashes, like `reads-minecraft-login.json`.
3. Change the words inside.
4. Open `index.html` and drop your file on it. If something is wrong, it tells you what. If it is right, the rule works until you close the page.
5. Try something that should set it off, then a few normal programs or commands that should not.

## A rule for programs

```json
{
  "level": "stop",
  "title": "May read the passwords saved in your browser",
  "why": "It knows the file where Chrome, Edge and Brave keep your passwords, and how to unlock it.",
  "normal": "Browsers and password managers do this when you import passwords. A game or a mod should not.",
  "find": [
    { "text": ["Google\\Chrome\\User Data", "BraveSoftware\\Brave-Browser"] },
    { "exact": ["Login Data"] },
    { "text": ["encrypted_key"], "calls": ["CryptUnprotectData"] }
  ]
}
```

- **level:** `stop` is for things normal programs almost never do. `careful` is for things some normal programs do. `info` is for things most programs do.
- **title, why, normal:** short and simple. Write "may" or "can", because a clue is not proof.
- **find:** every line must be found. In one line, any one clue is enough. Add `"need": 2` if you want two from the same line.
  - `text` is words anywhere in the file. Big and small letters are the same. Write `\` as `\\`.
  - `exact` is the same, but big and small letters must match. Use it for short words that would match by luck.
  - `calls` is the name of a Windows function. Leave off the A or W at the end.
  - `libs` is a DLL the program uses, like `ws2_32.dll`.
- **expected:** you can leave it out. It is for a `careful` rule that a well-known part, like a browser engine, sets off in many normal programs. `text` is something only that part has, and `what` says what it is. The sign is then listed as a common ability with that reason. If the same file also has it in any other place, it is a warning again.

```json
"expected": [
  { "text": ["vfwcap"], "what": "FFmpeg, a video tool that many programs use" }
]
```

- **unless:** you can leave it out. It is for a `careful` rule that is the weaker twin of a `stop` rule, like `"unless": "antivirus-off"`. The twin is not shown when the strong one was found.

## A rule for commands

```json
{
  "for": "command",
  "level": "careful",
  "title": "Turns off your firewall",
  "why": "It lets other computers reach yours.",
  "normal": "Some server guides do this.",
  "example": "netsh advfirewall set allprofiles state off",
  "find": [
    { "text": ["netsh ... state off", "ufw disable"] }
  ]
}
```

It works the same way, with three differences:

- **for:** always `command`.
- **example:** a made-up command that sets the rule off. The tests run it through the checker, and nobody runs it for real. If it needs a web address, use `example.com`.
- **find:** only has `text`. Three dots mean "anything in between". Two dots mean the same, but inside one command only, so `nc .. -e` does not match `nc; echo -e`. A clue must be a whole word, so `| sh` does not match `| sha256sum`. A space at the end means that the word must end there.

You don't need to think about coded or cut-up words. The checker opens those first, and your rule sees the plain command.

## A rule for a tool

It says what a program was made with, or which well-known part is in it.

```json
{
  "for": "tool",
  "kind": "framework",
  "name": "Electron",
  "says": "A desktop app made of web pages. It brings its own copy of the Chrome browser.",
  "find": [
    { "text": ["Electron/"] }
  ],
  "version": "Electron/(\\d+\\.\\d+\\.\\d+)"
}
```

- **for:** always `tool`.
- **kind:** `language`, `framework`, `engine` (for games), `compiler`, `installer` or `library`.
- **name, says:** the name, and one short line for someone who has never heard of it.
- **find:** every line must be found, like in the other rules. Big and small letters must match.
  - `text` is words in the program itself. Files that are packed in it don't count.
  - `libs` is a library that the program names: a `.dll`, a .NET namespace, a Go module or a Rust crate. A star at the end means any ending, like `avcodec-*`.
  - `sections` is the name of a part of the file, like `.wixburn`.
- **version:** you can leave it out. It is a [pattern](https://developer.mozilla.org/docs/Web/JavaScript/Guide/Regular_expressions) that starts at the word from `text`. What is in the round brackets is shown as the version. With a pattern, the word only counts where the pattern fits.
- **names:** you can leave it out. It turns a version into the name that people know, like `{ "35.0": "11" }`.
- **newer:** you can leave it out. `true` means that the real version can be newer than the one in the file.
- **language:** you can leave it out. It is the language of the programs that are made with this tool.
- **unless:** you can leave it out. It is a list of other tool rules. If one of them was found, this one is not shown.

Many programs only talk about a tool. A list of file types can say "Godot Engine", and that program is not a game. So look for words that only the tool itself writes, and try your rule on a few programs that are not made with it.

## Good rules

- Use words that are rare. `password` is in half of all programs. `Google\\Chrome\\User Data` is not.
- A `stop` rule for programs needs at least 2 clues, because it scares people.
- A rule that shouts at normal programs is worse than no rule.
- Windows itself knows many of these words too, because it has to look at its own settings. The name of a setting alone is not enough for `stop`. Ask for something that shows that the program uses it, like a whole command or the full registry path of a trick.
- Write rules from what you read or saw yourself. Don't copy them from another project unless its licence allows it.
- Never send malware here, not even in a ZIP.
