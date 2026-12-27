// The last scorecard seen for each match, so it can be read with no connection.
const key = (matchId) => `krikbuzz:match:${matchId}`;

export function loadMatch(matchId) {
  try {
    return JSON.parse(localStorage.getItem(key(matchId)));
  } catch {
    return null;
  }
}

export function saveMatch(matchId, { state, balls, info }) {
  try {
    localStorage.setItem(key(matchId), JSON.stringify({ state, balls: balls.slice(-30), info, savedAt: Date.now() }));
  } catch { /* storage full or blocked: the live page still works */ }
}
