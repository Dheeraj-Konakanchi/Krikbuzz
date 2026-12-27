// Rejects AI text containing a number that is not in the facts it was given.
const WORDS = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100, century: 100,
  fours: 4, sixes: 6,
};

export function numbersIn(text) {
  const found = (String(text).match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  for (const word of String(text).toLowerCase().match(/[a-z]+/g) ?? []) {
    if (Object.hasOwn(WORDS, word)) found.push(WORDS[word]);
  }
  return found;
}

export function isGrounded(text, facts) {
  const allowed = new Set(numbersIn(JSON.stringify(facts)));
  return numbersIn(text).every((n) => allowed.has(n));
}
