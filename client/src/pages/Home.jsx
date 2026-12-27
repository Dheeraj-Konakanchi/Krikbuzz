import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatOvers } from '../../../shared/scorecard.js';
import { api } from '../lib/api.js';

const LABELS = { live: 'Live', upcoming: 'Not started', paused: 'Paused', completed: 'Finished' };

export function StatusTag({ status }) {
  return <span className={`tag tag-${status}`}>{LABELS[status]}</span>;
}

function MatchCard({ match }) {
  const line = (team) => match.innings.find((i) => i.battingTeam === team.name);
  return (
    <li>
      <Link to={`/match/${match.id}`} className="match-card">
        <div className="match-card-top"><StatusTag status={match.status} /><span>{match.venue}</span></div>
        {match.teams.map((team) => {
          const innings = line(team);
          return (
            <div className="match-card-team" key={team.name}>
              <span>{team.name}</span>
              {innings ? <span className="num">{innings.runs}/{innings.wickets} <small>({formatOvers(innings.legalBalls)})</small></span> : <span className="muted">Yet to bat</span>}
            </div>
          );
        })}
        <p className="match-card-foot">
          {match.result?.text ?? (match.chase ? `Need ${match.chase.runs} from ${match.chase.balls} balls` : match.innings.length ? 'First innings in progress' : 'Waiting for the first ball')}
        </p>
      </Link>
    </li>
  );
}

export default function Home() {
  const [matches, setMatches] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => api('/matches').then((r) => { setMatches(r.matches); setError(null); }).catch(setError), []);
  useEffect(() => {
    load();
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), 5000);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <div className="page narrow">
      <h1>Matches</h1>
      {error && (
        <div className="notice" role="alert">
          <p>{error.message}</p>
          <button type="button" className="button" onClick={load}>Try again</button>
          {!matches && <p><Link to="/match/demo">Open the last saved scorecard</Link></p>}
        </div>
      )}
      {!matches && !error && <div role="status" aria-label="Loading matches"><div className="skeleton tall" /><div className="skeleton tall" /></div>}
      {matches?.length === 0 && <p className="notice">No matches yet. Check back soon.</p>}
      <ul className="match-list">{matches?.map((m) => <MatchCard key={m.id} match={m} />)}</ul>
    </div>
  );
}
