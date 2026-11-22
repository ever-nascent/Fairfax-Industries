# Readability tools

Scripts for bringing the bot in line with the Laws of Readable Code in `CLAUDE.md`, one Law at a time.
They exist so the work is cheap and safe: the scripts make the changes and prove them, and nobody rewrites files by hand unless a Law needs judgment.

Run everything from the repo root. None of these start the bot.

## The plan

One Law per pass, across every file, with a commit after each.

| Day | Pass | How |
| --- | --- | --- |
| 1 | Names in `src/utils/farm` | `autoname.js` |
| 2 | Names in games, server, shop, help and tools | `autoname.js` |
| 3 | Line length and comments everywhere, then split anything over 1,000 lines | `wrap.js`, `breaklines.js`, `split.js` |
| 4 | Long functions and deep nesting in the fight engine and Descend | by hand |
| 5 | Long functions and deep nesting in games, server and screens | by hand |
| 6 | Doc comments, tables and duplication | by hand |
| 7 | Second read of the riskiest files | by hand |

Names go before line length, because longer names make lines longer.

## See what is left

```powershell
node tools/readability/audit.js (git ls-files "src/**/*.js" "tools/*.js" "assets/**/*.js")
```

It counts bad names, code lines over 120 characters, functions over 50 lines and blocks nested past 3, and lists the folders that need work.

## Names

```powershell
node tools/readability/autoname.js src/utils/farm/stats.js --dry
```

`--dry` lists every badly named variable that has no name yet, as `line:name`, how often it is used, and the line it is declared on. Nothing is written.

Give the missing names in a small config file, then run it for real:

```json
{ "keep": [],
  "defaults": { "e": "enemyUnit", "h": "hero" },
  "lines": { "120:k": "damageScale" } }
```

```powershell
node tools/readability/autoname.js src/utils/farm/stats.js my-config.json
```

- `defaults` names every variable with that old name in the file. Use it for a letter that always means the same thing.
- `lines` names one variable by the line it is declared on. It wins over `defaults`.
- `keep` lists names to leave alone. It defaults to `x` and `y`, which stay when they are real coordinates in drawing code. Pass `[]` in a file that is not drawing code.
- Sort and reduce pairs, `catch (e)`, `i`, `ctx`, `msg`, `btn` and a few others are named without being asked.

The run renames, wraps long comments and breaks long lines in one go. It refuses, and writes nothing, when a new name would collide with or hide another variable. Pick a different name and run it again.

What the renamer gets right on its own:

- It follows scope, so two different `e` variables in one file can get two different names.
- A shorthand key keeps its key: `{ d }` becomes `{ d: descent }`. Saved fields and exports do not change.
- It never touches property names, strings or comments.

Keep the config files out of the repo. They are scratch work.

## Line length and comments

```powershell
node tools/readability/wrap.js src/utils/farm/stats.js
node tools/readability/breaklines.js src/utils/farm/stats.js
```

`wrap.js` wraps long `//` comments and moves a long trailing comment above its line.

`breaklines.js` only adds line breaks. After every break it checks that the code's syntax tree is identical, so it cannot change behaviour. Lines that are long because of one message string stay long, which the 8th Law allows. A line it cannot break needs a hand rewrite.

## Splitting a file over 1,000 lines

```powershell
node tools/readability/shape.js src/utils/farm/play.js
node tools/readability/names.js src/utils/farm/play.js
node tools/readability/split.js src/utils/farm/play.js my-split.json
```

`shape.js` shows what stands in the way. `names.js` lists the top-level statements with their lines, to choose where to cut. `split.js` moves whole statements, with the comments above them, into a folder beside the file. The file stays as a short index that re-exports the parts, so nothing that imports it changes.

```json
{ "dir": "play",
  "indexNote": "//\n// The code lives in ./play, one file per part.",
  "moves": { "SOME_CONSTANT": "rules" },
  "parts": [
    { "name": "rules", "from": 1,   "header": "// What this part holds." },
    { "name": "fights", "from": 240, "header": "// What this part holds." }
  ] }
```

A part imports from the parts before it. A function it needs from a later part gets a one-line forwarder that looks it up on first call. `split.js` stops with a message when something cannot be moved safely.

`classsplit.js` does the same for one big class: it moves groups of methods into their own files, the way `engine/fight.js` is built.

## Proving nothing changed

Run both after every pass, before committing.

```powershell
node tools/readability/check.js
```

Runs the tests and compares the failing checks with `baseline-failing-checks.txt`. Some tests were already failing before this work began, mostly from reworded embed text. Only a check that fails now and did not before counts against a change. Three checks fail at random on untouched code, and the script marks them: run it again before blaming an edit.

After the owner fixes or rewords tests, save a new list with `node tools/readability/check.js --save`. Never save a new list to make a failure you caused go away.

```powershell
node tools/readability/compare.js
```

Checks the last commit out into a temp folder and plays it against the working tree: 85,000 seeded Descend rolls and 1,200 fought rooms must match exactly. Use it for any change under `src/utils/farm`.

## Rules that do not bend

- Behaviour never changes. The 14th Law beats the other thirteen.
- Never change string or template text, numbers, regexes, `customId`s, embed text, emoji, saved field names, object keys or event names.
- Never rename something another file imports unless every caller changes in the same step.
- Never run or `require` `src/index.js` or `src/deploy-commands.js`. Loading them logs the live bot in. Check syntax with `node --check <file>`.
- Do not restart the bot. The owner does that.
- Leave the files under `test/` alone. They are the safety net.
- No source file goes over 1,000 lines.
- Source files use Windows line endings. The scripts keep them.
