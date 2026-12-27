import { useCallback, useEffect, useState } from 'react';
import { ballLabel } from '../../../shared/scorecard.js';
import { api } from '../lib/api.js';
import { BallDot } from './Scoreboard.jsx';

const SHOWN = 30;

function Summaries({ matchId, subscribe }) {
  const [summaries, setSummaries] = useState([]);
  const load = useCallback(() => api(`/matches/${matchId}/summaries`).then((r) => setSummaries(r.summaries)).catch(() => {}), [matchId]);
  useEffect(() => {
    load();
    return subscribe((message) => {
      if (message.type === 'connected') load();
      if (message.type === 'summary') setSummaries((old) => [message.summary, ...old].slice(0, 4));
    });
  }, [load, subscribe]);
  const [latest] = summaries;
  if (!latest) return null;
  return (
    <details className="summary card">
      <summary><span>Last innings: {latest.battingTeam} {latest.score}</span></summary>
      <p>{latest.summary}</p>
      <ul>{latest.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
      <small className="muted">{latest.by === 'ai' ? 'Written by AI from the scorecard' : 'Written from the scorecard'}</small>
    </details>
  );
}

export default function Commentary({ matchId, state, balls, subscribe }) {
  const [count, setCount] = useState(SHOWN);
  const latest = balls.slice(-count).reverse();
  return (
    <>
      <Summaries matchId={matchId} subscribe={subscribe} />
      {!latest.length && <p className="empty">No balls yet. Commentary starts with the first delivery.</p>}
      <ol className="feed" aria-label="Ball by ball commentary, newest first">
        {latest.map((ball) => {
          const over = ball.game === state.game && state.innings.find((i) => i.number === ball.innings)?.overs.find((o) => o.over === ball.over);
          const closes = over?.complete && balls.findLast((b) => b.game === ball.game && b.innings === ball.innings && b.over === ball.over) === ball;
          return (
            <li key={ball.seq}>
              {ball.result && <p className="feed-break">{ball.result.text}</p>}
              {closes && <p className="feed-break">End of over {over.over}: {over.runs} {over.runs === 1 ? 'run' : 'runs'}{over.wickets > 0 && `, ${over.wickets} wicket${over.wickets > 1 ? 's' : ''}`}</p>}
              <div className={`feed-ball ${ball.wicket ? 'is-wicket' : ''}`}>
                <span className="feed-over">{ball.over - 1}.{ball.ball}</span>
                <BallDot label={ballLabel(ball)} />
                <p>{ball.commentary}{ball.commentaryBy === 'ai' && <span className="ai-mark" title="Written by AI from this ball's data">AI</span>}</p>
              </div>
            </li>
          );
        })}
      </ol>
      {balls.length > count && <button type="button" className="button quiet" onClick={() => setCount((n) => n + SHOWN)}>Show earlier balls</button>}
    </>
  );
}
