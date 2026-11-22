// Random picks. `randomInt` can be swapped out in tests for a fixed sequence.
const crypto = require('node:crypto');

// A whole number from 0 up to, but not including, `upperBound`.
const randomInt = (upperBound) => crypto.randomInt(upperBound);
// One entry of `choices`, picked by `randomIndex`.
const pickRandom = (choices, randomIndex = randomInt) => choices[randomIndex(choices.length)];

// A shuffled copy of `entries`. The one passed in is left alone.
function shuffle(entries, randomIndex = randomInt) {
  const shuffled = [...entries];
  for (let lastIndex = shuffled.length - 1; lastIndex > 0; lastIndex--) {
    const swapIndex = randomIndex(lastIndex + 1);
    [shuffled[lastIndex], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[lastIndex]];
  }
  return shuffled;
}

// Short id for games and trivia rounds (goes in button custom ids).
// Never all digits: JavaScript lists number-like object keys first,
// so a team saved under "12345678" would jump ahead of sign-up order.
const shortId = () => {
  const id = crypto.randomUUID().slice(0, 8);
  return /^\d+$/.test(id) ? shortId() : id;
};

module.exports = { randomInt, pickRandom, shuffle, shortId };
