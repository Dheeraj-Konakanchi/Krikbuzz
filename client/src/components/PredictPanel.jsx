import { useCallback, useEffect, useState } from 'react';
import { BUCKETS, openOver, sameOver } from '../../../shared/predictions.js';
import { currentInnings } from '../../../shared/scorecard.js';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import SignInPrompt from './SignInPrompt.jsx';

const outcome = (p) => {
  if (p.status === 'pending') return 'Waiting for the over';
  if (p.status === 'void') return 'Over not bowled';
  return `${p.actualRuns} ${p.actualRuns === 1 ? 'run' : 'runs'}, +${p.points}`;
};

export default function PredictPanel({ matchId, state, loops, subscribe }) {
  const { user } = useAuth();
  const [mine, setMine] = useState([]);
  const [board, setBoard] = useState(null);
  const [choice, setChoice] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const loadMine = useCallback(() => (user
    ? api(`/matches/${matchId}/predictions`).then((r) => setMine(r.predictions)).catch(() => {})
    : setMine([])), [matchId, user]);
  const loadBoard = useCallback(() => api(`/matches/${matchId}/leaderboard`).then((r) => setBoard(r.leaderboard)).catch(() => setBoard((b) => b ?? [])), [matchId]);

  useEffect(() => {
    loadMine();
    loadBoard();
    return subscribe((message) => {
      if (message.type === 'connected') { loadMine(); loadBoard(); }
      if (message.type === 'over_settled') {
        loadMine();
        if (message.leaderboard) setBoard(message.leaderboard);
      }
    });
  }, [loadMine, loadBoard, subscribe]);

  const open = openOver(state);
  const openKey = `${open.game}.${open.innings}.${open.over}`;
  useEffect(() => { setChoice(null); setError(null); }, [openKey]);

  const placed = mine.find((p) => sameOver(p, open));
  const over = currentInnings(state)?.overs.at(-1);
  const closed = state.result && !loops;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { prediction } = await api(`/matches/${matchId}/predictions`, { method: 'POST', body: { over: open.over, innings: open.innings, bucket: choice } });
      setMine((list) => [prediction, ...list]);
    } catch (e) {
      setError(e.message);
      loadMine();
    }
    setBusy(false);
  };

  return (
    <>
      {closed ? <p className="empty">This match has finished, so predictions are closed.</p> : (
        <form onSubmit={submit} className="card predict">
          <fieldset disabled={!user || Boolean(placed) || busy}>
            <legend>How many runs in over {open.over}{state.result || over?.over >= 20 || currentInnings(state)?.ended ? ' of the next innings' : ''}?</legend>
            <p className="muted">{over && !over.complete && open.over > 1 ? `Open until over ${over.over} ends.` : 'Closes when the over’s first ball is bowled.'} 10 points for the right range, 3 for the one next to it.</p>
            <div className="buckets">
              {BUCKETS.map((b) => (
                <label key={b} className="bucket">
                  <input type="radio" name="bucket" value={b} checked={(placed?.bucket ?? choice) === b} onChange={() => setChoice(b)} />
                  <span>{b}</span>
                </label>
              ))}
            </div>
            {user && !placed && <button className="button" disabled={!choice}>{busy ? 'Saving…' : 'Lock in my prediction'}</button>}
          </fieldset>
          {placed && <p className="success" role="status">You picked {placed.bucket} for over {placed.over}. Good luck!</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {!user && <SignInPrompt>to predict.</SignInPrompt>}
        </form>
      )}
      <h2>Leaderboard</h2>
      {!board && <div className="skeleton" role="status" aria-label="Loading leaderboard" />}
      {board?.length === 0 && <p className="empty">Nobody has scored yet.{!closed && ' Make the first prediction.'}</p>}
      {board?.length > 0 && (
        <div className="table-wrap"><table className="leaders">
          <thead><tr><th scope="col">Fan</th><th scope="col">Spot on</th><th scope="col">Overs</th><th scope="col">Points</th></tr></thead>
          <tbody>{board.map((row) => (
            <tr key={row.userId} className={row.userId === user?.id ? 'me' : ''}><th scope="row"><span className="rank">{row.rank}</span>{row.name}{row.userId === user?.id && ' (you)'}</th><td>{row.exact}</td><td>{row.predictions}</td><td><strong>{row.points}</strong></td></tr>
          ))}</tbody>
        </table></div>
      )}
      {mine.length > 0 && (
        <><h2>Your predictions</h2><ul className="history">{mine.slice(0, 8).map((p) => (
          <li key={p.id}><span>Over {p.over}, innings {p.innings}: <strong>{p.bucket}</strong></span><span className={p.points ? 'success' : 'muted'}>{outcome(p)}</span></li>
        ))}</ul></>
      )}
    </>
  );
}
