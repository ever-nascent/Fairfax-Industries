// /help pages: Staff & Config.

// The category and its pages. `tools` holds the lookups book() builds once for every category.
module.exports = () => ({
  key: 'staff', label: 'Staff & Config', about: 'Setup and moderation commands', emoji: 'abrams',
  pages: [
    { title: '/xp-config', command: 'xp-config', text: 'Chat XP per message and its cooldown, voice XP, where level-ups are announced (off until a channel is set) and turning them off or on, channels with no XP, the max level, and how often Soul Bags drop.' },
    { title: '/command-channels', command: 'command-channels', text: "Choose where each command can be used. `only` makes a command work just in the channels you add, `block` keeps it out of a channel, `reset` clears a command's rules and `show` lists them all. A category covers its channels. A rule on a command covers all of its subcommands. This command itself works everywhere." },
    { title: '/xp', command: 'xp', text: "Change a member's XP or level. Level follows XP; no souls are paid for levels given this way. Every edit goes to the audit log and the member's history." },
    {
      title: '/souls (staff)', command: 'souls',
      text: "The staff side of `/souls`: add, take, set or reset a member's souls, see their **history**, a **report** of what paid souls in and out, and **reset-all** (every member's server balance to 0 after a confirm; hero souls stay, a backup is saved first).",
    },
    { title: '/lfg-config', command: 'lfg-config', text: "Set LFG up (`setup` makes the roles, an LFG category and a first region), post the **LFG Pings** dropdown, close lobbies, the empty-lobby timeout, game modes, and the region channels and their roles." },
    { title: '/reaction-roles', command: 'reaction-roles', text: 'Build an emoji-to-role menu as a draft (`new`, `add`, `remove`, `preview`, then post it), or edit one already posted by its message ID (`menu-add`, `menu-remove`, `menu-edit`, `menu-change`, `delete`). Give a menu an `unlock-role` to make it a gate for the server: picking anything on it also gives that role, and you decide what the role can see.' },
    { title: '/auto-mod', command: 'auto-mod', text: 'Censored phrases: a message with one (as a whole word, any case or accent) is deleted and the author is warned. Members with Manage Messages are exempt.' },
    { title: '/giveaway', command: 'giveaway', text: 'Runs giveaways. `start` makes one with a prize, a duration (`30m`, `2h`, `1d 12h`) and how many winners, and shows a preview you can edit before you post it. Members press **Enter** to join and press it again to leave. The winners are drawn and announced when time is up. `end` draws now, `reroll` picks new winners from the entries who have not won, `list` shows the running ones.' },
    { title: '/embed', command: 'embed', text: 'Posts an embed message in a channel you pick. A pop-up takes the title, message, color, a big picture and a footer. Only the message is needed. Pick a role in `ping` to ping it above the embed.' },
    { title: '/say', command: 'say', text: 'Posts a message as the Bot in a channel you pick. A pop-up takes the message. Pick a role in `ping` to ping it above the message.' },
    { title: '/export-chat', command: 'export-chat', text: 'Saves a whole channel as one HTML file and sends it to you privately. Download it and open it in a browser. You can only export a channel you can read. A very long channel is cut to its newest messages.' },
    { title: '/audit-log-config', command: 'audit-log-config', text: "What #audit-log records (every event can be turned on or off), ignored channels and members, the channel, the new-account warning, and a member's full history." },
    { title: '/setup', command: 'setup', text: 'Walks you through setting this server up, one step at a time: the welcome message, the audit log, support tickets, temporary voice channels, go-live alerts, level-up announcements, Hideouts, LFG, the Jackpot and tournament organizers. Every step has a **Skip** button. Run it again to change something.' },
    { title: '/welcome-config', command: 'welcome-config', text: 'The welcome message for new members: on or off, the channel, and the text (`{member}`, `{server}` and `{count}` are filled in). `preview` shows it as new members will see it, with buttons to edit the text and style.' },
    { title: '/stream-config', command: 'stream-config', text: "The Twitch and TikTok go-live alerts: the channel, the Streamer names, who gets pinged (a role or nobody) and the text under the stream title. `preview` shows the settings and a sample alert, with a button to edit the description." },
    { title: '/shop-config', command: 'shop-config', text: "Sets up this server's Shop: sections on or off, every price, the Hideout level, and where Color Roles are made." },
    { title: '/tournament-config', command: 'tournament-config', text: 'The roles that can run tournaments (`organizer-add`, `organizer-remove`, `show`). Staff with Manage Server always can.' },
    { title: '/jackpot-config', command: 'jackpot-config', text: "**channel** sets where the Jackpot's winner is announced (leave it empty to turn the post off). **auto** turns the Monday draw on or off (off by default). **draw** draws the winner now." },
    { title: '/hideout-config', command: 'hideout-config', text: "The category Hideouts are made in, and removing a member's Hideout for good. Turn Hideouts on or off for the Shop with `/shop-config section`." },
    { title: '/tempvoice', command: 'tempvoice', text: 'Temporary voice channels. `setup` makes a category with a **Create Channel** and a controls channel. `add` / `remove` / `edit` manage Creator Channels (the name, with `{user}` and `{number}`, the starting user limit and bitrate), `panel` posts the controls, `show` lists them.' },
    { title: '/farm-config', command: 'farm-config', text: 'Bot owner only: turns Hero Farming cooldowns off for testing. A restart turns them back on.' },
  ],
});
