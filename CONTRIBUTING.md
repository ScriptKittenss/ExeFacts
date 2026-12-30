# Help with ExeFacts

Thanks for being here. You don't need to be good at code to help. Pick one of these, the fastest one is first.

## 1. Report a wrong answer (2 minutes)

Did the page shout at a normal program, or say nothing about a bad one? [Tell us here](https://github.com/ScriptKittenss/ExeFacts/issues/new/choose). A wrong red answer is the most important kind.

**Never upload the file.** The name, the place you got it from and the SHA-256 from the report are enough. For malware, send only the SHA-256 or a VirusTotal link.

## 2. Add a warning sign (one evening, no code)

A warning sign is one small text file. [RULES.md](RULES.md) shows how to make one, and you can test it by dropping it on the page.

The easiest start is a [rule for a tool](RULES.md#a-rule-for-a-tool). It teaches the page to recognise one more thing that programs are made with, like a game engine. It never changes an answer, so you can't break much.

New here? Look at the [good first issues](https://github.com/ScriptKittenss/ExeFacts/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22).

## 3. Change the code

You need [Node.js](https://nodejs.org) 20 or newer, and nothing else.

1. Fork the repo and make a branch.
2. Change something in `src` or `rules`. The README says [which file does what](README.md#change-the-code).
3. Run `node build.mjs`. It checks the rules and writes `index.html`. Don't change `index.html` by hand.
4. Run `node --test`. If you fix a bug, add a test that fails without your fix.
5. Open `index.html` and try it.
6. Open a pull request. Say what was wrong and what you changed, in a few lines.

If GitHub says that `index.html` has a conflict, take the newest `main`, run `node build.mjs` again and commit the new file.

For something big, open an issue first, so that you don't do work for nothing.

## What we can't take

- **Real malware,** not in an issue, a pull request, a ZIP or a test. The tests use made-up files that only hold words.
- **Private data,** like passwords, tokens or your own documents. Look at a command before you paste it.
- **Anything that sends data out.** The page must work without the internet, and files must stay on the device.
- **The word "safe".** The page shows clues and never promises that a file is fine.
- **Rules copied from another project,** unless its licence allows it and you name it.

## Writing for the page

Use short words and short sentences, so that someone who is new to PCs gets it. Write "may" or "can", because a clue is not proof.

Stuck? Ask in the issue that you are working on. No question is too small.
