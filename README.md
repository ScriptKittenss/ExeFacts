<div align="center">

<img src="icons/icon.svg" width="72" alt="">

# ExeFacts

[![tests](https://github.com/ScriptKittenss/ExeFacts/actions/workflows/tests.yml/badge.svg)](https://github.com/ScriptKittenss/ExeFacts/actions/workflows/tests.yml)
[![license](https://img.shields.io/github/license/ScriptKittenss/ExeFacts)](LICENSE)

**Know what it does before you run it.**

See what a downloaded `.exe` can do, or what a command from a "prove you are human" page (ClickFix) really does.<br>You get the facts in plain English, with the evidence.

### [Open ExeFacts](https://scriptkittenss.github.io/ExeFacts/)

Free and open source. Nothing to install. Nothing leaves your PC.

**New to open source?** Pick a [good first issue](https://github.com/ScriptKittenss/ExeFacts/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22). Many need no code.

<a href="https://scriptkittenss.github.io/ExeFacts/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/home-dark.png"><img src="docs/home.png" width="860" alt="The ExeFacts page: a box to check a file, a box to check a command, and a label with the facts about a sample program"></picture></a>

</div>

- **Private:** nothing leaves your PC. The page is blocked from connecting to the internet, except to load one of its own videos if you press play.
- **Nothing to install:** open the site, or download this project and double click `index.html`. It works offline too.
- **Honest:** it never says that something is safe. It can miss things, and it does not replace your antivirus.

## What you get

| A file | A command |
| --- | --- |
| ![A sample report that says: don't run this file](docs/report.png) | ![A sample report that says: don't run this command](docs/command.png) |

Both are made-up samples. Press **See a sample report** on the page to open them.

## Files

An `.exe` holds code, text, and a list of the Windows functions that the program wants to use. ExeFacts reads the text and that list. It never runs the file.

Most downloads are packed, so it also looks inside: UPX, ZIP, 7-Zip and CAB, installers made with NSIS, Inno Setup, WiX or MSI, single-file .NET programs, Python programs made with PyInstaller, and apps made with Tauri. Every program it finds in there gets the same check, and the report says in which file a sign was found. What it can't open, it says so: RAR, files with a password, and locks like VMProtect and Themida.

**Locked programs:** it names the common locks, also when their usual section names are gone. It never tries to open a lock. A program that unpacks itself when it starts gets "can't see inside", also when the tool is unknown. This was tried on 22 test programs with VMProtect 3, on more than 130 with Themida, and on 1,644 normal files, where no name was wrong. The Enigma check was only tried on made-up files.

**About the app:** the report also says what the program tells about itself: its name, version, maker, icon, the name on its signature, and when it was built. And it says what it was made with, like Rust, Go, .NET, Python, Qt, Electron, Unity, NSIS or Inno Setup, often with the version and the list of libraries. For an installer, it looks at the app in it. All of this can be faked, so it never changes the answer, and the page does not verify signatures. Anything that is only likely is marked as likely.

**ZIP files:** drop a `.zip` as it is, and every program, script and shortcut in it gets its own answer, with the worst one on top. It works for `.7z`, `.cab` and `.msi` files too. If a file in it needs a password or can't be read, the report says so.

It reads `.dll` files too. A big installer can take a minute. The page shows how far it is, stays usable, and has a Cancel button.

**Shortcuts:** a `.lnk` file can start a hidden command, and fake invoices and games use that. Drop one, and you see the whole command, checked like any other, and the tricks that hide it.

If you drop something else, like a RAR or a disc image, it tells you what that is and what to do next. The text of a script, like a `.bat` or a `.ps1`, can go straight to the command checker.

## Commands

Many websites now trick people with "paste this command to prove that you are human", and the command installs malware. Paste it into ExeFacts instead of your terminal.

It cuts the command into steps and says what each step does. It opens parts that are written in Base64, hex or backwards, and finds words that are cut up or spelled with lookalike letters. It knows PowerShell, the Windows command prompt, and the shells on Mac and Linux.

It has its own words for about 370 commands, including the ones that scams like. For thousands of others it shows one line from the [tldr pages](https://github.com/tldr-pages/tldr), marked with their name. Those lines only explain. They never change the answer.

## Help

[CONTRIBUTING.md](CONTRIBUTING.md) shows three ways to help. The fastest one takes 2 minutes: tell us about a wrong answer.

## Add a warning sign

Each sign is one small rule file, and you don't need to know how to code. Read [RULES.md](RULES.md).

## How often is it wrong about normal things?

**Files:** checked on December 30, 2026 with 521 normal Windows programs. They include Node.js, Firefox, Inkscape, Git, WinSCP, NetHack, a game built on the Doom engine, the Stride game studio and 105 programs from Wine.

- 516 had no warning signs
- 1 got "be careful", because it can run hidden PowerShell commands. That is really in it.
- 4 got "can't see inside" or "part of this file can't be read"
- 0 got "don't run this file"

It was also run on 14,979 system files of Windows 10, Windows Server 2022 and Windows Server 2025, from Microsoft's own images. Only one name got "don't run": `browserexport.exe`, which really reads the passwords that Chrome saved, to import them. Windows tools like `Taskmgr.exe` and `regedit.exe` get "be careful", because they know the settings that malware changes.

**Commands:** checked on the same day with 8,216 blocks of commands and code from the guides of about 3,900 npm and Python packages:

- 7,857 had no warning signs
- 255 got "be careful", most of them because they download code and run it at once
- 104 got "not known here" or "can't read all of it"
- 0 got "don't run this command". Some did at first, like writing a system to an SD card, and those signs were fixed.

**Installers:** 26 big downloads were opened too, like the setup files of Git, OBS Studio, ShareX, Audacity, Notepad++, Mod Organizer, Vortex and Playnite. None got "don't run this file". 5 got "be careful", and each one has what the report says: Mod Organizer, Vortex, Sandboxie and Audacity hold a program that can change other running programs, and yt-dlp can read browser cookies.

**ZIP files:** 23 downloads that come as a ZIP or 7z, like the portable versions of OBS Studio, Notepad++, Git, PowerShell and FFmpeg. 17 had no warning signs, 4 got "be careful", 2 had a file that can't be read, and none got "don't run".

Many normal apps have a browser engine, Node.js or FFmpeg inside, and those can do unusual things by design. The report lists that as a common ability and says where it comes from. If any other part of the same file can do it too, it is a warning again.

It has not been tried on real malware yet.

Try it on your own programs: `node tools/try-folder.mjs "C:\Program Files"`

## What it can't do

It finds clues, not proof. A clever file or command can hide from it. It can't read locked or encrypted parts, and it does not open web addresses, so it can't see what a command downloads. Very big files are only opened up to a limit, and the report says so. It is not an antivirus, so the reports link to VirusTotal for a second opinion.

## Change the code

You need [Node.js](https://nodejs.org) 20 or newer. There is nothing else to install.

```
node build.mjs    checks every rule and writes index.html
node --test       runs the tests
node tools/tldr.mjs   makes the list of explanations again, from a fixed tldr release
```

- `src/reader.js` reads the `.exe`, `src/open.js` finds what is packed inside, `src/boxes.js` and `src/unpack.js` open it, and `src/scan.js` holds the rules against it
- `src/command.js` reads a command, and `src/programs.js` says what well-known programs do
- `src/archive.js` gives each file in a ZIP its own answer
- `src/kinds.js` says what a file is when it is not an `.exe`, and `src/shortcut.js` reads shortcuts
- `src/about.js` reads the name, the icon, the signature and the tools that made a program. The words it looks for are in `rules/tools`
- `src/work.js` runs the slow part in a worker, so that the page does not freeze
- `src/app.js`, `src/words.js`, `src/page.html` and `src/style.css` are the page
- `videos/list.json` names the videos on the page. Each one has an `.mp4`, the still picture as `.webp`, and what it says as `.vtt`. A phone video, 720 by 1280, gets `"tall": true`. Keep the `.mp4` under 6 MB

File endings, like `.bat` and `.hta`, are all in `src/file-types.js`. Add new ones there and nowhere else: a test fails if a list of them is typed in another file. Put other shared lists in the file that is named for them, like the list of known programs in `src/programs.js`.

The tests use pretend programs that only hold words (some of them packed with the real packers), and made-up commands that only point at example.com. There is no malware here, so please don't add any.

## Licence

MIT. The reader started from [patchspy](https://github.com/ScriptKittenss/patchspy). A few of the checks that name locks follow the rules of [Detect It Easy](https://github.com/horsicq/Detect-It-Easy) (MIT). The one-line explanations of commands come from the [tldr pages](https://github.com/tldr-pages/tldr) by the tldr-pages contributors, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), shortened. Zstandard and Brotli are unpacked with code from [fzstd](https://github.com/101arrowz/fzstd) and [brotli.js](https://github.com/devongovett/brotli.js), see [vendor/LICENSES.txt](vendor/LICENSES.txt). The font is Schibsted Grotesk, under the [SIL Open Font License](fonts/OFL-SchibstedGrotesk.txt). The voice in the video is a computer voice, [Kokoro 82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0).
