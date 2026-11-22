// /help pages: Other Commands.

// The category and its pages. `tools` holds the lookups book() builds once for every category.
module.exports = () => ({
  key: 'more', label: 'Other Commands', about: 'Item lookup, invite link, this menu', emoji: 'pocket',
  pages: [
    {
      title: '/voice', command: 'voice',
      text: [
        'Join a **Creator Channel** and you get your own voice channel. It is deleted when it is empty. You can use the buttons in the controls channel or `/voice`.',
        '',
        '**Channel**',
        '`name`, `limit`, `bitrate`, `region`, `nsfw`, `thread`',
        '**Access**',
        '`lock`, `hide`, `waiting-room` (you choose who gets in), `trust`, `untrust`, `invite`, `block`, `unblock`, `kick`',
        '**Ownership**',
        '`claim` (when the owner left), `transfer`, `delete`',
        '',
        'Your name, limit and bitrate are remembered for your next channel.',
      ].join('\n'),
    },
    {
      title: '/item', command: 'item',
      text: [
        "Look up **any shop item** (and the legendaries). Start typing: the list finds it even with typos.",
        '',
        "- **Details:** what it does, its in-game cost, what it's built from and upgrades into (with a **View Upgrade Tree** dropdown).",
        '- **Enhanced** and **Corrupted:** what those versions do.',
        "- Anyone else who presses the buttons gets the page privately.",
      ].join('\n'),
    },
    { title: '/invite', command: 'invite', text: 'A button to add The Shopkeeper to another server. Souls, levels and heroes there are its own.' },
    { title: '/help', command: 'help', text: 'This menu.' },
  ],
});
