# The Laws of Readable Code

> "Programs should be written for people to read, and only incidentally for machines to execute."
> Structure and Interpretation of Computer Programs

These are hard rules for every line of code in this bot: new code, edited code, and code you pass through. The owner reads this code himself. If he has to trace a name, unwind a pyramid of ifs, or compare two copies of the same logic to see what a piece does, the code is wrong even when it runs.

Readability never changes behavior. Every law below works inside Law 14.

---

## 1st Law: Reduce Nested If/Else

Nested if/else makes the reader keep every condition above in their head to know why a line runs. Handle the cases that end early first, with a guard clause, and let the main path run down the left edge of the function.

- Use an early `return`, `continue`, or `break` for the case that stops.
- Drop an `else` that follows a `return`, `throw`, `continue`, or `break`.
- A nested ternary like `a ? b : c ? d : e` is nesting too. Use an if/else-if chain, a lookup object, or a small named function.
- Aim for at most two levels of `if` inside any function.

```js
// Before
function claimDaily(member) {
  if (member) {
    const wallet = getWallet(member.id);
    if (!wallet.claimedToday) {
      wallet.souls += 500;
      wallet.claimedToday = true;
      return 'Claimed';
    } else {
      return 'Already claimed';
    }
  } else {
    return 'No member';
  }
}

// After
function claimDaily(member) {
  if (!member) return 'No member';
  const wallet = getWallet(member.id);
  if (wallet.claimedToday) return 'Already claimed';

  wallet.souls += 500;
  wallet.claimedToday = true;
  return 'Claimed';
}
```

Careful: code after an if/else runs for both branches. Only return early when nothing after the block still has to run. Keep every check exactly as it was: `==` stays `==`, `??` stays `??`, `||` stays `||`.

---

## 2nd Law: Use Functions

One function does one job. When a function grows past about 50 lines, or does several steps in a row, break it into small named functions in the same file. Each piece then reads on its own and can be tested on its own.

- A comment that labels a section of a function is a function name waiting to happen. Turn the section into a function with that name.
- A command's `execute` that switches on subcommands gets one function per subcommand.
- A big render or build function gets one function per part it draws or builds.
- Name functions with a verb phrase that says what they do: `buildShopEmbed`, `pickWinningTicket`, `drawHeroPortrait`.
- Don't wrap a single obvious line in a function just to have one.

```js
// Before
async function buyRole(interaction, price, roleId) {
  // check the member can afford it
  const wallet = getWallet(interaction.user.id);
  if (wallet.souls < price) {
    return interaction.reply({ content: `You need ${price} Souls.`, ephemeral: true });
  }
  // take the souls and give the role
  wallet.souls -= price;
  saveWallet(interaction.user.id, wallet);
  await interaction.member.roles.add(roleId);
  // tell the shop channel
  const shopChannel = interaction.guild.channels.cache.get(getShopChannelId(interaction.guild.id));
  await shopChannel.send(`${interaction.member} bought <@&${roleId}>`);
}

// After
async function buyRole(interaction, price, roleId) {
  if (!canAfford(interaction.user.id, price)) return replyTooPoor(interaction, price);
  await chargeAndGiveRole(interaction.member, price, roleId);
  await announcePurchase(interaction.guild, interaction.member, roleId);
}
```

When you move code into a function: a `return`, `break`, or `continue` inside it now leaves the new function, not the caller, so return a value the caller acts on. Keep every `await`. Keep side effects in the same order. A function that must change an outer `let` has to return the new value, since a number or string passed in is a copy.

---

## 3rd Law: Meaningful Names and Comments

### Names

Every variable, parameter, loop variable, and arrow parameter says what it holds. A reader should understand it without scrolling up to see where it came from.

- **No vague words.** `what`, `done`, `it`, `thing`, `stuff`, `data`, `info`, `value`, `result`, `item` when it is generic, `obj`, `arr`, `list`, `tmp`, `temp`, `val`, `res`, `ret`, `out`, `cur`, `flag`, `ok`, `fn`, `cb`.
- **No single letters.** `i`, `j`, `k`, `n`, `a`, `b`, `c`, `d`, `e`, `s`, `t`, `r`, `m`, `p`, `v`, `w`, `h`, `el`.
- **No abbreviations.** `msg`, `btn`, `ch`, `cfg`, `opts`, `idx`, `cnt`, `num`, `str`, `prev`, `acc`, `gid`, `uid`, `ms`, `dmg`, `ctx`.
- **A single word is fine when it names the exact thing:** `guild`, `member`, `channel`, `interaction`, `embed`, `hero`, `button`, `price`, `souls`. A generic word gets the kind of thing it is: `savedSettings`, `heroList`, `winningTicket`.
- **Booleans read as yes/no questions:** `isFinished`, `hasClaimed`, `alreadyPaid`.
- **Allowed to stay:** `x` and `y` when they are real coordinates in drawing code, and the names of standard library and discord.js APIs.

| Before | After |
| --- | --- |
| `for (const what of report.failed)` | `for (const unreadPart of report.failed)` |
| `let done = false` | `let isRoundOver = false` |
| `catch (e)` / `catch (err)` | `catch (error)` |
| `const msg = await channel.send(...)` | `const message = await channel.send(...)` |
| `heroes.sort((a, b) => b.souls - a.souls)` | `heroes.sort((left, right) => right.souls - left.souls)` |
| `rows.reduce((acc, row) => acc + row.souls, 0)` | `rows.reduce((total, row) => total + row.souls, 0)` |
| `for (let i = 0; i < slots.length; i++)` | `for (let slotIndex = 0; slotIndex < slots.length; slotIndex++)` |
| `const ctx = canvas.getContext('2d')` | `const context = canvas.getContext('2d')` |
| `const w = 640, h = 360` | `const width = 640, height = 360` |
| `setTimeout(fn, ms)` | `setTimeout(closeLobby, delayMs)` |

### Comments

Explain the why. Let the code say the what. A comment that repeats the line under it is noise and one more thing to keep in sync.

```js
// Bad: says what the code already says
let total = 0; // start the total at 0
for (const wallet of wallets) { // go through each wallet
  total += wallet.souls; // add the souls
}

// Good: says why
// Banked Souls are left out on purpose: the leaderboard ranks what members can spend today.
const total = wallets.reduce((sum, wallet) => sum + wallet.souls, 0);
```

- Keep existing comments. Update one when it names something you renamed.
- Write comments in plain words. No parenthetical asides: give the extra point its own sentence or cut it.

---

## 4th Law: Avoid Deep Nesting

Nesting is any block inside a block: ifs, loops, `try`/`catch`, callbacks, `switch` cases, `.then` chains, nested ternaries. Every level is one more thing the reader has to hold in their head before they reach the line that does the work. Law 1 is about if/else; this law covers every kind of block.

Keep a function body to about three levels deep. Ways to get there:

- **Guard clauses** for the cases that stop early. See Law 1.
- **Move an inner loop's body into a named function.** The outer loop then reads as one line per step.
- **Use `.filter`, `.find`, or `.some`** in place of a loop wrapped around an if.
- **Use `async`/`await`** in place of `.then` pyramids and callbacks inside callbacks.
- **Join two ifs with `&&`** when neither has an else.
- **Use a lookup object** in place of a nested `switch`.
- **Wrap `try`/`catch` around only the call that can throw**, not the whole function.

```js
// Before: five levels deep before the work happens
async function payWinners(guild, tournament) {
  try {
    for (const team of tournament.teams) {
      if (team.placed) {
        for (const playerId of team.players) {
          if (playerId !== guild.ownerId) {
            await addSouls(playerId, prizeFor(team.place));
          }
        }
      }
    }
  } catch (error) {
    console.error(error);
  }
}

// After
async function payWinners(guild, tournament) {
  const placedTeams = tournament.teams.filter((team) => team.placed);
  for (const team of placedTeams) await payTeam(guild, team);
}

async function payTeam(guild, team) {
  const prize = prizeFor(team.place);
  const paidPlayers = team.players.filter((playerId) => playerId !== guild.ownerId);
  for (const playerId of paidPlayers) await addSoulsSafely(playerId, prize);
}
```

`if (a) { if (b) { ... } }` becomes `if (a && b) { ... }` only when neither if has an else.

---

## 5th Law: Eliminate Code Duplication

The same logic written twice means two places to fix every bug and two copies that slowly drift apart until one of them is wrong. Write each piece of logic once and call it from every place that needs it. This is DRY: Don't Repeat Yourself. Its opposite is WET: Write Everything Twice.

- **Same or nearly the same block, three lines or more, or a non-trivial expression, in two places:** make it one named function and call it from both. This counts inside one file and across files.
- **Copies that differ slightly:** pass the difference in as a parameter. Never keep tweaked copies.
- **Look before you write.** `src/utils/` already has helpers for formatting, embeds, randomness, guilds, and permissions. Reuse what is there before writing a new one.
- **A chain of similar ifs that maps an input to an output** becomes a lookup table.
- **A magic value used in several places** becomes one named constant.

```js
// Before
const laneReward = Math.round(baseSouls * 1.25 * (1 + bonusPercent / 100));
const jungleReward = Math.round(campSouls * 1.25 * (1 + bonusPercent / 100));
const siegeReward = Math.round(towerSouls * 1.25 * (1 + bonusPercent / 100));

// After
const REWARD_MULTIPLIER = 1.25;
const boostedReward = (souls) => Math.round(souls * REWARD_MULTIPLIER * (1 + bonusPercent / 100));

const laneReward = boostedReward(baseSouls);
const jungleReward = boostedReward(campSouls);
const siegeReward = boostedReward(towerSouls);
```

```js
// Before
function rankColor(rank) {
  if (rank === 'Initiate') return 0x8a8a8a;
  if (rank === 'Seeker') return 0x4f9d69;
  if (rank === 'Alchemist') return 0x3f7fbf;
  return 0xffffff;
}

// After
const RANK_COLORS = { Initiate: 0x8a8a8a, Seeker: 0x4f9d69, Alchemist: 0x3f7fbf };
const rankColor = (rank) => RANK_COLORS[rank] ?? 0xffffff;
```

**When repeating yourself is fine:**

- Two pieces of code look alike but mean different things and would change for different reasons. Merging them ties together things that should move apart.
- The shared function would be used only once.
- In a test, spelling out the expected value is clearer than building it with a helper. A test should read like the thing it checks.

---

## 6th Law: Document What Each Function Is For

A reader should know what a function gives back, and anything a caller must know, before reading its body. Put a short `//` comment above every exported function and above any function whose name can't say everything.

- Say what it returns or does, in one or two sentences.
- Say what a caller must know: units like milliseconds or Souls, side effects like saving to disk or sending a message, when it throws, what `null` means.
- Mention a parameter only when its name doesn't already say it.
- Use `//` comments like the rest of the bot, not `/** */` blocks.

```js
// Before
const payout = (bet, mult, cap) => Math.min(Math.floor(bet * mult), cap);

// After
// Souls paid for a winning bet: the bet times its multiplier, rounded down, never more than the game's cap.
const payout = (bet, multiplier, maxPayout) => Math.min(Math.floor(bet * multiplier), maxPayout);
```

```js
// Saves the member's new balance to disk and returns it. Throws if the member would go below 0 Souls.
async function spendSouls(memberId, amount) { ... }
```

---

## 7th Law: Follow the House Style

Code that looks the same everywhere reads faster, because the reader stops noticing the style and sees only the logic. Match the bot's style and the file you are in:

- CommonJS: `require` at the top, `module.exports = { ... }` at the bottom.
- Two-space indents, single quotes, semicolons, trailing commas in multi-line lists.
- `const` unless the value really changes. Arrow functions for small helpers.
- `//` comments.
- In a file: requires, then constants, then helpers, then the main functions, then exports.

Don't reformat code you aren't otherwise changing.

---

## 8th Law: Keep Lines Short

Newspapers print in narrow columns because a short line is read in one glance. A line that runs off the side of the screen hides its end.

- Aim for lines under 100 characters. Never go over 120 for code or comments.
- Break a long condition, argument list, call chain, or object one piece per line.
- Never split a string or template literal to make a line shorter: that risks changing the text members see. A line that is long only because of one message string may stay long.

```js
// Before
const titleCase = (text) => text.replace(PATTERN, (word, at) => (word[0] === '<' || (at > 0 && SMALL_WORDS.has(word)) ? word : word[0].toUpperCase() + word.slice(1)));

// After
const keepsItsCase = (word, position) => word[0] === '<' || (position > 0 && SMALL_WORDS.has(word));
const capitalize = (word) => word[0].toUpperCase() + word.slice(1);
const titleCase = (text) => text.replace(
  PATTERN,
  (word, position) => (keepsItsCase(word, position) ? word : capitalize(word)),
);
```

---

## 9th Law: Read Top to Bottom

People read left to right and top to bottom. A call nested inside a call inside a call runs from the inside out, so the reader has to find the middle and work backwards. JavaScript has no pipe operator, so write the steps in the order they happen: a method chain with one step per line, or named steps one after another.

```js
// Before: starts in the middle
const topThree = takeFirst(sortBySouls(removeBots(guild.members.cache.map(toEntry))), 3);

// After: one step per line, in order
const topThree = guild.members.cache
  .map(toEntry)
  .filter((entry) => !entry.isBot)
  .sort((left, right) => right.souls - left.souls)
  .slice(0, 3);
```

---

## 10th Law: No Throwaway Variables

A variable that is set and then used once on the very next line, with a name that adds nothing, is one more thing to read and remember. Return or pass the value directly, or chain the steps.

```js
// Before
const embed = buildRankEmbed(member);
return embed;

const filtered = heroes.filter((hero) => hero.unlocked);
const names = filtered.map((hero) => hero.name);
return names;

// After
return buildRankEmbed(member);

return heroes
  .filter((hero) => hero.unlocked)
  .map((hero) => hero.name);
```

Keep the variable when its name explains a step the chain doesn't, or when the value is used more than once. Law 3 wins over this one.

---

## 11th Law: Transform Data, Don't Hand-Build It

An empty array filled by a loop makes the reader run the loop in their head to learn what comes out. `map`, `filter`, `find`, `some`, `every`, `reduce`, and `Object.entries` say what comes out in one word.

```js
// Before
const names = [];
for (const hero of heroes) {
  if (hero.unlocked) names.push(hero.name);
}
let anyBroke = false;
for (const wallet of wallets) {
  if (wallet.souls === 0) anyBroke = true;
}

// After
const names = heroes.filter((hero) => hero.unlocked).map((hero) => hero.name);
const anyBroke = wallets.some((wallet) => wallet.souls === 0);
```

**Keep the plain loop when:**

- It awaits each step in order. Discord calls run one at a time on purpose. Never turn an awaited loop into `Promise.all`, because that changes what happens.
- It stops early with `break` after doing work along the way.
- It changes several things at once, or a `reduce` would be harder to read than the loop.

---

## 12th Law: Align Tables of Data

When a block is a table, with rows of the same shape, line its columns up so it reads like one. The eye can then run down a column and compare.

```js
// Before
const STARTER_ITEMS = [
  { name: 'Extra Health', slot: 'Vitality', price: 800 },
  { name: 'Headshot Booster', slot: 'Weapon', price: 800 },
  { name: 'Mystic Burst', slot: 'Spirit', price: 800 },
];

// After
const STARTER_ITEMS = [
  { name: 'Extra Health',     slot: 'Vitality', price: 800 },
  { name: 'Headshot Booster', slot: 'Weapon',   price: 800 },
  { name: 'Mystic Burst',     slot: 'Spirit',   price: 800 },
];
```

Only align real tables: lookup maps, lists of rows, groups of related constants. Don't align ordinary statements in a function. Every rename would knock them out of line again.

---

## 13th Law: The Read-Back Test

Readable means someone else can tell you what the code does. Hand a function to a reader who has never seen it. From its name, its doc comment, and one read through, they should be able to say what it does and why. If they can't, rename, split, or add the missing why until they can.

Every readability pass on this bot gets a second reader who does exactly this, function by function.

---

## 14th Law: Refactor With a Safety Net

A readability change that changes what the bot does is a bug, not a cleanup.

- **Know where you are going before you move code.** Decide the end shape of a function first, then get there in small steps.
- **Never change** string or template text, numbers, regexes, `customId`s, embed text, emoji, saved JSON field names, object keys, event names, or anything another file imports, unless every caller changes with it in the same step.
- **Watch shorthand keys.** `{ hero }` in an object is a key too. Renaming the local means writing `{ hero: clearerName }`.
- **Run the tests before and after.** `npm test`. A check that passed before and fails after is a bug in the refactor. Tests are what make it safe to refactor; where tests don't reach, go slower and read the diff twice.
- **Check syntax without starting the bot.** Use `node --check <file>`. Never run or `require` `src/index.js`: loading it logs the live bot in.
- **A 43-line conditional is a sign to stop and refactor.** Laws 1, 2, and 4 are the way out.
