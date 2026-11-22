// /help pages: Tickets.

// The category and its pages. `tools` holds the lookups book() builds once for every category.
module.exports = () => ({
  key: 'tickets', label: 'Tickets', about: 'Support tickets: panels, claiming, transcripts', emoji: 'warden',
  pages: [
    {
      title: 'Using Tickets',
      text: [
        '**1. Open**',
        'Press the button on a ticket panel, or run `/ticket open`. You get a private channel with the staff. You can have **1** ticket open per panel.',
        '',
        '**2. Talk**',
        'Some panels ask a few questions first. Your answers are posted in the ticket. Staff can **Claim** the ticket. Once claimed, only the staff member who took it writes in it. Thread tickets have no claiming. They close by locking the thread, and staff can `/ticket reopen` them. `/ticket add` and `/ticket remove` let other people in or out.',
        '',
        '**Close Requests**',
        'Staff can run `/ticket closerequest` to ask you if your issue is resolved. Press **Accept** to close the ticket or **Deny** to keep it open. If a delay was set and nobody answers, it closes by itself.',
        '',
        '**3. Close**',
        'Press **Close** or run `/ticket close`. The whole chat is saved as an HTML file in the transcript channel and sent to you privately, then the channel is deleted. You are then asked in a DM to rate the ticket from **1** to **5** and can add a comment. Staff see it in the transcript channel.',
      ].join('\n'),
    },
    { title: '/ticket', command: 'ticket', text: 'Everyone can `open` a ticket and `close` their own. Ticket staff can `reopen` a closed thread ticket by its number, go `on-call` for thread tickets, `closerequest` (with an optional `close_delay` in hours), `add`, `remove`, `rename`, `claim`, `unclaim`, `transfer`, `switchpanel` and `autoclose-exclude` (this ticket never closes by itself) inside a ticket.\n\n`tag` sends a saved text snippet in the channel. Start typing the tag id and pick it from the list.\n\n`stats user` shows a member\'s tickets opened, tickets claimed, first answer time and the ratings of the tickets they claimed. `stats server` shows the whole server: tickets opened, open, closed, first answer time, ticket length, rating and who claimed the most. Both count tickets closed since tickets were switched on.' },
    { title: '/managetags', command: 'managetags', text: 'Ticket admins make the tags staff send with `/ticket tag`: `add` opens a pop-up for the text (adding an existing id changes it), `delete` removes one, `list` shows them all. A server can have up to **100** tags.' },        { title: '/ticket-config', command: 'ticket-config', text: '`setup` makes the **Ticket Admin** and **Ticket Support** roles, a transcripts channel and a Tickets category.\n\n`panel-create` makes a panel with its button and shows a preview you can edit before you post it, `panel-delete` and `panel-list` manage them.\n\n`form-set` gives a panel up to **5** questions that members answer before a ticket opens, `form-clear` removes them.\n\n`panel-create thread:true` and `panel-mode` make a panel open **private threads** in its channel instead of channels (give your support role Manage Threads in that channel so staff can see them, or have staff go `/ticket on-call`).\n\n`feedback` turns the rating DM after a ticket closes on or off.\n\n`autoclose` closes tickets after hours with no message or no staff answer, or when the opener leaves.\n\n`addadmin`, `removeadmin`, `addsupport`, `removesupport` and `viewstaff` choose the staff, `blacklist` stops someone opening tickets, and `transcripts` sets where transcripts go.\n\nStaff with Manage Server always count as ticket admins.' },
  ],
});
