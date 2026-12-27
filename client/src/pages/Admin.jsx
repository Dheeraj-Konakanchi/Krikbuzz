import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatOvers } from '../../../shared/scorecard.js';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { StatusTag } from './Home.jsx';

export default function Admin() {
  const { user, checking } = useAuth();
  const [matches, setMatches] = useState([]);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(false);
  const isAdmin = user?.role === 'admin';
  const load = useCallback(() => api('/matches').then((r) => setMatches(r.matches)).catch((e) => setNote({ error: true, text: e.message })), []);
  useEffect(() => {
    if (!isAdmin) return undefined;
    load();
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [isAdmin, load]);

  if (checking) return <div className="page narrow"><div className="skeleton tall" role="status" aria-label="Loading" /></div>;
  // Hiding this page is only a convenience: the server checks the role on every request.
  if (!isAdmin) return <div className="notice"><h1>Admins only</h1><p>Log in with an admin account to control the simulator.</p><Link className="button" to="/login" state={{ from: '/admin' }}>Log in</Link></div>;

  const simulate = async (match, body) => {
    setBusy(true);
    try {
      const result = await api(`/matches/${match.id}/simulate`, { method: 'POST', body });
      setNote({ text: body.balls ? `Bowled ${result.bowled} balls in ${match.title}.` : `${match.title} is now ${result.status}.` });
      await load();
    } catch (e) {
      setNote({ error: true, text: e.message });
    }
    setBusy(false);
  };

  return (
    <div className="page narrow">
      <h1>Match control</h1>
      <p className="muted">Start, pause or step the ball simulator. The demo match always stays live.</p>
      <p role="status" className={note?.error ? 'error' : 'success'}>{note?.text}</p>
      <ul className="match-list">
        {matches.map((m) => {
          const innings = m.innings.at(-1);
          return (
            <li key={m.id} className="card admin-row">
              <div><StatusTag status={m.status} /><h2><Link to={`/match/${m.id}`}>{m.title}</Link></h2>
                <p className="muted">{innings ? `${innings.battingTeam} ${innings.runs}/${innings.wickets} (${formatOvers(innings.legalBalls)})` : 'No balls yet'}, ball {m.lastSeq}</p></div>
              <div className="actions">
                {!m.loops && (m.status === 'live'
                  ? <button type="button" className="button quiet" disabled={busy} onClick={() => simulate(m, { action: 'pause' })}>Pause</button>
                  : <button type="button" className="button" disabled={busy} onClick={() => simulate(m, { action: 'start' })}>{m.status === 'completed' ? 'Play again' : 'Start'}</button>)}
                <button type="button" className="button quiet" disabled={busy} onClick={() => simulate(m, { balls: 1 })}>Bowl 1 ball</button>
                <button type="button" className="button quiet" disabled={busy} onClick={() => simulate(m, { balls: 30 })}>Bowl 30 balls</button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
