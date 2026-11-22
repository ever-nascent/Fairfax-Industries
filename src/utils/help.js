// /help: every page of the help menu, and the message that shows one ("an in-depth, interactive help menu
// that goes over every
// command, and what it does and how to use the bot", with tutorials for Hero Farming, Descend and the Shop).
// A category is a list of pages; the dropdowns pick a category and a page, Back / Next step through it (a
// tutorial is just a category whose
// first pages are steps). A page with `command` also gets "How To Use" fields built from that command's own
// options (its `data`), so a new
// option shows up here by itself. Every number is read from the code's constants, so the help stays right
// when they change.
// Commands a member can't use are left out: staff commands (default_member_permissions), Fairfax-only ones
// outside Fairfax (`homeOnly`), and
// /souls' "Staff:" subcommands for members without Manage Server. To add a command: give it a page below
// (test/help.test.js checks every one has one).
// The command: commands/general/help.js; the dropdowns and buttons: components/help.js.
//
// The code lives in the folder of the same name, one file per part. This file hands every part's exports to
// the rest of the bot.

module.exports = {
  ...require('./help/format'),
  ...require('./help/book'),
  ...require('./help/message'),
};
