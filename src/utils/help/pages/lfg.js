// /help pages: LFG.

// The category and its pages. `tools` holds the lookups book() builds once for every category.
module.exports = () => ({
  key: 'lfg', label: 'LFG', about: 'Find people to play Deadlock with', emoji: 'seven',
  pages: [
    {
      title: '/lfg', command: 'lfg',
      text: [
        'Looking for a game? Run `/lfg` **inside an LFG region channel** (like #lfg-na).',
        '',
        '- I ping the LFG role for that mode and open a **voice lobby** for you.',
        '- **Ranked** uses your rank role and locks the lobby to players within one rank of you (Eternus plays only with Eternus).',
        '- One open lobby per person. An empty lobby deletes itself after a few minutes, and its post with it.',
        '- Pick which LFG pings you get from the **LFG Pings** dropdown your server staff posted.',
      ].join('\n'),
    },
  ],
});
