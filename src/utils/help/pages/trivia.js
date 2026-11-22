// /help pages: Trivia & Lockle.
const { soulsText } = require('../../format');
const xp = require('../../economy/xp');
const { DAILY_PAY } = require('../../games/lockle');
const { list } = require('../format');

// The category and its pages. `tools` holds the lookups book() builds once for every category.
module.exports = ({ ic }) => ({
  key: 'trivia', label: 'Trivia & Lockle', about: "Dynamo's quiz and the daily guess-the-hero", emoji: 'dynamo',
  pages: [
    {
      title: '/trivia', command: 'trivia',
      text: [
        `${ic('dynamo')}**Dynamo's Classroom.** One question about heroes or items, one guess, only you can answer. No mode = any question.`,
        '',
        `- A right answer pays ${soulsText(xp.TRIVIA_BASE)}, plus ${soulsText(xp.TRIVIA_STEP)} for every right answer in a row before it (up to ${xp.TRIVIA_MAX_STREAK} in a row). A wrong answer or running out of time resets the streak.`,
        `- Only ${xp.TRIVIA_DAILY} right answers a day pay (midnight UTC); after that it's for fun.`,
        '- Some questions are buttons, some a dropdown, some you type in a pop-up; those get more time.',
        '- A Soul Boost doubles the pay.',
      ].join('\n'),
    },
    {
      title: '/lockle', command: 'lockle',
      text: [
        'Guess the hero from a **real high-rank build** (Ascendant and up). Pick your guess from the hero dropdowns; every wrong guess shows more of the build.',
        '',
        `- **\`/lockle daily\`:** the same build for everyone, new at midnight UTC. Private. Pays ${list(DAILY_PAY.map((p, i) => `${soulsText(p)} on guess ${i + 1}`))}.`,
        '- **`/lockle practice`:** a random build, public, no souls. Play as many as you like.',
      ].join('\n'),
    },
  ],
});
