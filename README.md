<div align="center">

<img src="icons/icon.svg" width="72" alt="">

# ExeFacts

**Know what it does before you run it.**

Check an `.exe` you downloaded, or a command that a website told you to paste.<br>You get the facts in plain English, with the evidence.

### [Open ExeFacts](https://scriptkittenss.github.io/ExeFacts/)

Free. Nothing to install. Nothing leaves your PC.

<a href="https://scriptkittenss.github.io/ExeFacts/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/home-dark.png"><img src="docs/home.png" width="860" alt="The ExeFacts page: a box to check a file, a box to check a command, and a label with the facts about a sample program"></picture></a>

</div>

- **Private:** nothing leaves your PC. The page is blocked from connecting to the internet.
- **Nothing to install:** open the site, or download this project and double click `index.html`. It works offline too.
- **Honest:** it never says that something is safe. It can miss things, and it does not replace your antivirus.

## What you get

| A file | A command |
| --- | --- |
| ![A sample report that says: don't run this file](docs/report.png) | ![A sample report that says: don't run this command](docs/command.png) |

Both are made-up samples. Press **See a sample report** on the page to open them.

## Files

An `.exe` holds code, text, and a list of the Windows functions that the program wants to use. ExeFacts reads the text and that list. It never runs the file.

Most downloads are packed, so it also looks inside: UPX, ZIP, 7-Zip and CAB, installers made with NSIS or Inno Setup, single-file .NET programs, Python programs made with PyInstaller, and apps made with Tauri. Every program it finds in there gets the same check, and the report says in which file a sign was found. What it can't open, it says so: RAR, files with a password, LZX packed CABs, and protectors like VMProtect and Themida.

It reads `.dll` files too. If you drop something else, like a ZIP, a shortcut or an `.msi`, it tells you what that is and what to do next. The text of a script, like a `.bat` or a `.ps1`, can go straight to the command checker.

## Commands

Many websites now trick people with "paste this command to prove that you are human", and the command installs malware. Paste it into ExeFacts instead of your terminal.

It cuts the command into steps and says what each step does. It opens parts that are written in Base64, hex or backwards, and finds words that are cut up or spelled with lookalike letters. It knows PowerShell, the Windows command prompt, and the shells on Mac and Linux.

## Add a warning sign

Each sign is one small rule file, and you don't need to know how to code. Read [RULES.md](RULES.md).

## How often is it wrong about normal things?

**Files:** checked on December 30, 2026 with 521 normal Windows programs. They include Node.js, Firefox, Inkscape, Git, WinSCP, NetHack, a game built on the Doom engine, the Stride game studio and 105 programs from Wine.

- 506 had no warning signs
- 11 got "be careful": Firefox, Electron and three Node.js programs can change other running programs, five FFmpeg ones can use a webcam, and one runs hidden PowerShell commands. Those things really are in them.
- 4 got "can't see inside" or "part of this file can't be read"
- 0 got "don't run this file"

**Commands:** checked on the same day with 8,216 blocks of commands and code from the guides of about 3,900 npm and Python packages:

- 7,857 had no warning signs
- 255 got "be careful", most of them because they download code and run it at once
- 104 got "not known here" or "can't read all of it"
- 0 got "don't run this command". Some did at first, like writing a system to an SD card, and those signs were fixed.

**Installers:** 26 big downloads were opened too, like the setup files of Git, OBS Studio, ShareX, Audacity, Notepad++, Mod Organizer, Vortex and Playnite. None got "don't run this file". Many got "be careful", because a big installer holds a hundred programs and one of them can often do something unusual.

It has not been tried on real malware yet.

Try it on your own programs: `node tools/try-folder.mjs "C:\Program Files"`

## What it can't do

It finds clues, not proof. A clever file or command can hide from it. It can't read locked or encrypted parts, and it does not open web addresses, so it can't see what a command downloads. Very big files are only opened up to a limit, and the report says so. It is not an antivirus, so the reports link to VirusTotal for a second opinion.

## Change the code

You need [Node.js](https://nodejs.org) 20 or newer. There is nothing else to install.

```
node build.mjs    checks every rule and writes index.html
node --test       runs the tests
```

- `src/reader.js` reads the `.exe`, `src/open.js` finds what is packed inside, `src/boxes.js` and `src/unpack.js` open it, and `src/scan.js` holds the rules against it
- `src/command.js` reads a command, and `src/programs.js` says what well-known programs do
- `src/kinds.js` says what a file is when it is not an `.exe`
- `src/app.js`, `src/words.js`, `src/page.html` and `src/style.css` are the page

The tests use pretend programs that only hold words (some of them packed with the real packers), and made-up commands that only point at example.com. There is no malware here, so please don't add any.

## Licence

MIT. The reader started from [patchspy](https://github.com/ScriptKittenss/patchspy). Zstandard and Brotli are unpacked with code from [fzstd](https://github.com/101arrowz/fzstd) and [brotli.js](https://github.com/devongovett/brotli.js), see [vendor/LICENSES.txt](vendor/LICENSES.txt). The font is Schibsted Grotesk, under the [SIL Open Font License](fonts/OFL-SchibstedGrotesk.txt).
