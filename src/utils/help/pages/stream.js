// /help pages: Live Alerts.

// The category and its pages. `tools` holds the lookups book() builds once for every category.
module.exports = () => ({
  key: 'stream', label: 'Live Alerts', about: 'Go-live alerts for Twitch and TikTok Streamers', emoji: 'grey_talon',
  pages: [
    {
      title: '/stream', command: 'stream',
      text: 'Live Alerts for Twitch and TikTok Streamers. `add` puts a Streamer on the Live Alerts list, and an alert posts in the alerts channel when they go live. `remove` takes a Streamer you added off the Live Alerts list. `list` shows every Streamer and where the alerts post. Staff can always add Streamers, and can let a role add them with `/stream-config streamer-role`. A Server can add up to **10** Streamers.',
    },
  ],
});
