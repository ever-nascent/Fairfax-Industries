// Fairfax Industries bot settings. Secrets like the token live in .env, not here.
module.exports = {
  // The bot's home server, Fairfax. DISCORD_GUILD_ID in .env overrides it.
  GUILD_ID: process.env.DISCORD_GUILD_ID || '1553860143639167086',
  // The bot owner's Discord user id, who is also the server owner. Passes every permission check
  // on staff commands in the home server.
  OWNER_ID: '1378474650010652762',
  // Default embed color. Placeholder Discord blurple until we pick the server's colors.
  BRAND_COLOR: 0x5865f2,
  // Green of the level flask. Used for short bot replies.
  REPLY_COLOR: 0x6aa98a,
  // Channel the go-live alerts are posted in: #streams-and-uploads.
  // Right-click a channel > Copy Channel ID.
  STREAM_CHANNEL_ID: '1554191144080908408',
  // Go-live alerts: the Twitch channel name, and the TikTok username without the @.
  TWITCH_LOGIN: 'charmedvt',
  TIKTOK_LOGIN: 'charmed.dl',
};
