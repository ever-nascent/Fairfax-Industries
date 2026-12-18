// /tournament-config (Manage Server): which roles are tournament organizers, the Verified Role
// and the Captain Role.
// A new Verified Role asks what to do about running tournaments: utils/server/verifiedRoleSwitch.js.
// A slash command. `data` is what Discord shows (name, description, options);
// `execute` runs when someone uses it.
// Tournaments themselves: utils/server/tournaments.js.
const { SlashCommandBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { requirePermission } = require('../../utils/permissions');
const { privateReply, replyEmbed } = require('../../utils/embeds');
const {
  organizerRoles,
  setOrganizerRole,
  verifiedRole,
  setVerifiedRole,
  captainRole,
  changeCaptainRole,
} = require('../../utils/server/tournaments');
const { start: askAboutVerifiedRole } = require('../../utils/server/verifiedRoleSwitch');

// The organizer roles as mentions, or what having none means.
const organizerRolesText = (roleIds) => (roleIds.length
  ? roleIds.map((id) => `<@&${id}>`).join(', ')
  : 'None. Only staff with Manage Server can run tournaments.');
// The Verified Role as a mention, or what having none means.
const verifiedRoleText = (roleId) => (roleId
  ? `<@&${roleId}>`
  : 'Off. Every player verifies in every tournament.');
// The Captain Role as a mention, or what having none means.
const captainRoleText = (roleId) => (roleId
  ? `<@&${roleId}>`
  : 'Off. A Captain only has the team role.');
const requiredRoleOption = (option) => option
  .setName('role')
  .setDescription('Role')
  .setRequired(true);

// /tournament-config show: the organizer roles, the Verified Role and the Captain Role.
async function showTournamentRoles(interaction) {
  const { guildId } = interaction;
  const sections = [
    `**Organizer Roles**\n${organizerRolesText(await organizerRoles(guildId))}`,
    `**Verified Role**\n${verifiedRoleText(await verifiedRole(guildId))}`,
    `**Captain Role**\n${captainRoleText(await captainRole(guildId))}`,
  ];
  return privateReply(interaction, sections.join('\n\n'));
}

// Why the Bot can't hand out `role` as the server's `roleName`, or null when it can.
// `roleName` is 'Verified Role' or 'Captain Role'. No role at all is fine: it turns that role off.
function whyNotGivenRole(interaction, role, roleName) {
  if (role?.id === interaction.guildId) return `@everyone can't be the ${roleName}.`;
  if (role?.managed) return 'That role belongs to an app. Pick another.';
  const isAboveBot = role && role.position >= interaction.guild.members.me.roles.highest.position;
  if (isAboveBot) {
    return `${role} is above my top role, so I can't give it. Move my role above it, or pick another.`;
  }
  return null;
}

// /tournament-config verified-role: saves the Verified Role, or turns it off when no role is given.
// A new role then asks what to do about the players in running tournaments and the old role.
async function changeVerifiedRole(interaction) {
  const { guildId } = interaction;
  const role = interaction.options.getRole('role');
  const refusal = whyNotGivenRole(interaction, role, 'Verified Role');
  if (refusal) return privateReply(interaction, refusal);
  const oldRoleId = await verifiedRole(guildId);
  await setVerifiedRole(guildId, role?.id ?? null);
  if (role && role.id !== oldRoleId) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    // asks about the players and the old role
    const switchQuestion = await askAboutVerifiedRole(
      interaction.guild,
      role.id,
      oldRoleId,
      interaction.user.id,
    );
    return interaction.editReply(switchQuestion);
  }
  return privateReply(
    interaction,
    role
      ? `${role} is the Verified Role. Approved players get it, and players who have it skip verifying.`
      : 'The Verified Role is off.',
  );
}

// /tournament-config captain-role: saves the Captain Role, or turns it off when no role is given.
// The Captains of running tournaments lose the old role and get the new one before the reply.
async function setCaptainRole(interaction) {
  const role = interaction.options.getRole('role');
  const refusal = whyNotGivenRole(interaction, role, 'Captain Role');
  if (refusal) return privateReply(interaction, refusal);
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await changeCaptainRole(interaction.guild, role?.id ?? null);
  const savedText = role
    ? `${role} is the Captain Role. Team Captains get it, and it moves when a team changes its Captain.`
    : 'The Captain Role is off.';
  return interaction.editReply({ embeds: [replyEmbed(savedText)] });
}

// /tournament-config organizer-add and organizer-remove: lets a role run tournaments, or stops it.
async function setOrganizer(interaction) {
  const { guildId } = interaction;
  const role = interaction.options.getRole('role');
  if (role.id === guildId) {
    return privateReply(interaction, '@everyone can\'t be an organizer role.');
  }
  const isAdding = interaction.options.getSubcommand() === 'organizer-add';
  const roleIds = await setOrganizerRole(guildId, role.id, isAdding);
  const changeLine = isAdding
    ? `${role} can now run tournaments.`
    : `${role} can no longer run tournaments.`;
  const rolesLine = organizerRolesText(roleIds);
  return privateReply(interaction, `${changeLine}\n\n**Organizer Roles**\n${rolesLine}`);
}

// The function each subcommand runs.
// organizer-add and organizer-remove are the fallback in `execute`.
const SUBCOMMAND_HANDLERS = {
  show:            showTournamentRoles,
  'verified-role': changeVerifiedRole,
  'captain-role':  setCaptainRole,
};

module.exports = {
  data: new SlashCommandBuilder()
    .setName('tournament-config')
    .setDescription('Staff: who can run tournaments, the Verified Role and the Captain Role.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addSubcommand((subcommand) => subcommand
      .setName('organizer-add')
      .setDescription('Let a role run tournaments.')
      .addRoleOption(requiredRoleOption))
    .addSubcommand((subcommand) => subcommand
      .setName('organizer-remove')
      .setDescription('Stop a role from running tournaments.')
      .addRoleOption(requiredRoleOption))
    .addSubcommand((subcommand) => subcommand
      .setName('verified-role')
      .setDescription('Approved players get this role, and players who have it skip verifying.')
      .addRoleOption((option) => option
        .setName('role')
        .setDescription('The role. Leave empty to turn it off.')))
    .addSubcommand((subcommand) => subcommand
      .setName('captain-role')
      .setDescription('Team Captains get this role, and it moves when a team changes its Captain.')
      .addRoleOption((option) => option
        .setName('role')
        .setDescription('The role. Leave empty to turn it off.')))
    .addSubcommand((subcommand) => subcommand
      .setName('show')
      .setDescription('The organizer roles, the Verified Role and the Captain Role.')),

  // Runs the subcommand's handler. Anything else is organizer-add or organizer-remove.
  async execute(interaction) {
    if (!(await requirePermission(interaction, PermissionFlagsBits.ManageGuild))) return;
    const runSubcommand = SUBCOMMAND_HANDLERS[interaction.options.getSubcommand()] ?? setOrganizer;
    return runSubcommand(interaction);
  },
};
