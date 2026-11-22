// /help pages: Mini-Games.
const { soulsText } = require('../../format');
const { MIN_BET, TIME_LIMIT_MINUTES } = require('../../games/casino');
const { list, multOf, times } = require('../format');

// The category and its pages. `tools` holds the lookups book() builds once for every category.
module.exports = ({ ic, doorman, pays, sinclair, bebop, yamato, silver, rem, pocket, paige, abrams, solomon }) => ({
  key: 'games', label: 'Mini-Games', about: 'Bet souls on 12 games, each hosted by a hero', emoji: 'the_doorman',
  pages: [
    {
      title: 'How Betting Works',
      text: [
        '`/mini-game game:<name> bet:<souls>` starts one game. Every game is hosted by a hero, in their own voice.',
        '',
        `- **Minimum bet** ${soulsText(MIN_BET)}, **no maximum**: bet your whole balance if you dare.`,
        '- The bet is taken when the game starts. The message is public, but only you can play it.',
        '- The payouts are the fair odds minus a small house cut.',
        `- **Time limit:** no click for ${TIME_LIMIT_MINUTES} minutes and the game is finished for you as it stands (Blackjack stands, a cash-out game cashes out what you banked). If nothing was revealed yet, you get the bet back.`,
        '- **Play Again** under a finished game starts the same game with the same bet.',
        '- **Duels:** Duel of Stances, Shotgun Roulette and Abrams\' Interrogation take an `opponent:`. They get **Accept / Decline** and stake the same bet; the winner takes the pot.',
        '',
        'Each game has its own page in this category.',
      ].join('\n'),
    },
    { title: '/mini-game', command: 'mini-game', text: 'One command for all the games. Pick the game, then the bet.' },
    {
      title: 'Guess the Door',
      text: `${ic('the_doorman')}**The Doorman's game.** Pick one of 3 rooms in The Baroness Hotel: one holds the souls. The Doorman opens an empty one, then you **Stay** or **Switch**.\n\nA win pays **${multOf(doorman)}** your bet. (Hint: think about why he opened that door.)`,
    },
    {
      title: 'Blackjack',
      text: `${ic('wraith')}**Wraith's table.** Get closer to 21 than the dealer without going over. **Hit**, **Stand**, **Double Down** or **Split**.\n\nA win pays **${pays('win')}** your bet, a blackjack **${pays('blackjack')}**. There's one **Joker** in the deck: whoever draws it wins the hand.`,
    },
    {
      title: 'Rabbit in the Hat',
      text: `${ic('sinclair')}**Sinclair's trick.** Watch the hats shuffle, then pick Hat 1, 2 or 3. Find the rabbit and win **${multOf(sinclair)}** your bet.`,
    },
    {
      title: 'Borrowed Time',
      text: `${ic('paradox')}**Paradox's clock.** Call whether the next hour is **Higher** or **Lower**. Each right call multiplies the prize by its odds (a long shot pays more). **Cash Out** any time; one wrong call loses it all.`,
    },
    {
      title: "Bebop's Bombs",
      text: `${ic('bebop')}**Bebop's minefield.** ${bebop.TILES} tiles hide ${bebop.BOMBS} ${ic('sticky_bomb')}sticky bombs. Every safe tile you open raises the prize. **Cash Out** whenever you like; hit a bomb and you lose the bet.`,
    },
    {
      title: 'Powder Keg',
      text: `${ic('holliday')}**Holliday's fuse.** The fuse burns and the multiplier climbs from 1×. Press **Cash Out** before the keg blows and you win your bet times the multiplier at that moment. Nobody knows when it blows, not even Holliday.`,
    },
    {
      title: 'Duel of Stances',
      text: `${ic('yamato')}**Yamato's rock-paper-scissors.** ${ic('power_slash')}Power Slash beats ${ic('flying_strike')}Flying Strike, Flying Strike beats ${ic('crimson_slash')}Crimson Slash, Crimson Slash beats Power Slash.\n\n- **Against Yamato:** a win pays **${multOf(yamato)}**, a tie gives the bet back.\n- **With \`opponent:\`** both pick in secret; the winner takes the pot, a tie refunds both. **Rematch** after.`,
    },
    {
      title: 'Shotgun Roulette',
      text: `${ic('silver')}**Silver's shotgun.** It's loaded with ${ic('shell_live')}live and ${ic('shell_blank')}blank shells: you see how many of each, not the order. You each have ${silver.CHARGES} ${ic('charge')}charges.\n\n- **Shoot** the other, or **Shoot Yourself**: a blank on yourself means you shoot again.\n- An empty gun reloads. Last one standing wins.\n- **Against Silver:** a win pays **${multOf(silver)}**. **With \`opponent:\`** the winner takes the pot.`,
    },
    {
      title: 'Remling Race',
      text: `${ic('rem')}**Rem's race.** Five ${ic('remling_red')}Remlings, each with its own chance to win (${list(rem.SHARES.map((s) => `${s}%`))}, dealt to the lanes at random every race). Back one from the dropdown: it shows each Remling's payout. A win pays from **${times(rem.oddsFor(Math.max(...rem.SHARES)))}** for the favourite to **${times(rem.oddsFor(Math.min(...rem.SHARES)))}** for the long shot.`,
    },
    {
      title: 'Deal or No Deal',
      text: `${ic('pocket')}**Pocket's suitcases.** ${pocket.CASES} cases hold from ${times(Math.min(...pocket.VALUES))} to ${times(Math.max(...pocket.VALUES))} your bet. Pick one to keep, then open the rest in rounds (${pocket.ROUNDS.join(', ')}). After each round Pocket makes an offer: **Deal** takes it, **No Deal** plays on. At the end, **Keep** your case or **Swap** it for the last one.`,
    },
    {
      title: "Don't Wake the Bookwyrm",
      text: `${ic('paige')}**Paige's hangman.** Guess a Deadlock name (a hero, ability or item) letter by letter from the two letter dropdowns, or press **Solve It** to type the whole thing (a wrong solve counts as a wrong guess).\n\n${paige.MAX_WRONG} wrong guesses wake the Bookwyrm and lose the bet. Solving pays **${times(paige.PAYOUT[0])}** with no wrong guesses, less for each one, down to **${times(paige.PAYOUT.at(-1))}**. The message shows what solving pays right now.`,
    },
    {
      title: "Abrams' Interrogation",
      text: `${ic('abrams')}**Abrams' Guess Who.** The culprit is one of the heroes. Each turn you get ${abrams.HAND} yes/no questions to pick from; the case board crosses off who it can't be. When you know, press **Accuse...** and name them.\n\n- **Solo:** at most ${abrams.MAX_QUESTIONS} questions. The right name pays **${times(abrams.PAYOUT[0])}** with no questions asked, less for each question, down to **${times(abrams.PAYOUT[abrams.MAX_QUESTIONS])}**. A wrong name loses.\n- **With \`opponent:\`** you each pick a secret hero and take turns. The first right accusation takes the pot; a wrong one hands it over.`,
    },
    {
      title: 'Find Mate',
      text: `${ic('solomon')}**Solomon's chess puzzles.** Pick a difficulty, then press **Submit Answer** and type your move in chess notation, like \`Qxf7\` or \`Rd8#\`. A move that is not legal costs nothing. A legal move that does not lead to mate costs one of **${solomon.ATTEMPTS}** attempts.\n\n- **Easy:** mate in **1**, pays **${times(solomon.DIFFICULTIES.easy.payout)}**.\n- **Medium:** mate in **2**, pays **${times(solomon.DIFFICULTIES.medium.payout)}**.\n- **Hard:** mate in **3**, pays **${times(solomon.DIFFICULTIES.hard.payout)}**. After each right move the Bot plays the defender's best reply and you go on.`,
    },
  ],
});
