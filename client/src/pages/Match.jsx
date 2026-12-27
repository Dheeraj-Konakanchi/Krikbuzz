import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import AskPanel from '../components/AskPanel.jsx';
import ChatPanel from '../components/ChatPanel.jsx';
import Commentary from '../components/Commentary.jsx';
import Graphs from '../components/Graphs.jsx';
import PredictPanel from '../components/PredictPanel.jsx';
import Scoreboard from '../components/Scoreboard.jsx';
import Scorecard from '../components/Scorecard.jsx';
import Tabs from '../components/Tabs.jsx';
import WicketAlerts from '../components/WicketAlerts.jsx';
import { useMatch } from '../lib/useMatch.js';
import { useMedia } from '../lib/useMedia.js';

export default function MatchPage() {
  const { id } = useParams();
  return <MatchCentre key={id} id={id} />;
}

function ConnectionNote({ connection, savedAt, hasScore }) {
  if (connection === 'live' || !hasScore) return null;
  const time = savedAt && new Date(savedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return (
    <p className="connection" role="status">
      {navigator.onLine ? 'Reconnecting. ' : 'You are offline. '}
      {time ? `Showing the scorecard saved at ${time}. ` : ''}Missed balls will be added when you are back.
    </p>
  );
}

function MatchCentre({ id }) {
  const match = useMatch(id);
  const wide = useMedia('(min-width: 1000px)');
  const [main, setMain] = useState('live');
  const [side, setSide] = useState('predict');
  const { state, balls, info, error } = match;

  if (error) {
    return (
      <div className="notice" role="alert">
        <h1>We can’t open this match</h1><p>{error.message}.</p>
        <button type="button" className="button" onClick={match.retry}>Try again</button> <Link to="/">See all matches</Link>
      </div>
    );
  }
  if (!state || !info) {
    return (
      <div className="page" role="status">
        <span className="sr">Loading the match</span>
        <div className="skeleton board-skeleton" /><div className="skeleton tall" />
        {!navigator.onLine && <p className="notice">You are offline and this match has not been saved on this device yet.</p>}
      </div>
    );
  }

  const panels = {
    live: { label: 'Live', body: <Commentary matchId={id} state={state} balls={balls} subscribe={match.subscribe} /> },
    card: { label: 'Scorecard', body: <Scorecard state={state} squads={info.squads} /> },
    graphs: { label: 'Graphs', body: <Graphs state={state} /> },
    predict: { label: 'Predict', body: <PredictPanel matchId={id} state={state} loops={info.loops} subscribe={match.subscribe} /> },
    chat: { label: 'Chat', body: <ChatPanel matchId={id} subscribe={match.subscribe} /> },
    ask: { label: 'Ask', body: <AskPanel matchId={id} /> },
  };
  const pick = (...ids) => ids.map((key) => ({ id: key, ...panels[key] }));

  return (
    <div className="page">
      <h1 className="sr">{info.title}</h1>
      <Scoreboard state={state} info={info} status={match.status} lastBall={balls.at(-1)} connection={match.connection} />
      <div className="under-board">
        <span className="muted">{info.venue}{match.connection === 'live' && match.viewers ? `. ${match.viewers} watching now` : ''}</span>
        <WicketAlerts matchId={id} />
      </div>
      <ConnectionNote connection={match.connection} savedAt={match.savedAt} hasScore />
      {wide ? (
        <div className="columns">
          <Tabs label="Match" tabs={pick('live', 'card', 'graphs')} active={main} onChange={setMain} />
          <Tabs label="Join in" tabs={pick('predict', 'chat', 'ask')} active={side} onChange={setSide} />
        </div>
      ) : (
        <Tabs label="Match" tabs={pick('live', 'card', 'predict', 'chat', 'ask', 'graphs')} active={main} onChange={setMain} />
      )}
    </div>
  );
}
