import { useEffect, useState } from 'react';
import { ballLabel, chase, currentInnings, formatOvers, rate, winChance } from '../../../shared/scorecard.js';

/** One plate per character, like the boards hung by hand at a cricket ground. */
function Plates({ value, label }) {
  return (
    <span className="plates">
      <span className="sr">{label}</span>
      <span aria-hidden="true">{[...String(value)].map((char, i) => <span className="plate" key={`${i}-${char}`}>{char}</span>)}</span>
    </span>
  );
}

export function BallDot({ label }) {
  const kind = label.startsWith('W') ? 'wicket' : label === '4' || label === '6' ? 'boundary' : /[a-z]/.test(label) ? 'extra' : 'run';
  return <span className={`dot dot-${kind}`}>{label === '0' ? <><span aria-hidden="true">•</span><span className="sr">0</span></> : label}</span>;
}

/** Spoken by screen readers: wickets, boundaries and over ends, not every single ball. */
function Announcer({ state, lastBall }) {
  const [text, setText] = useState('');
  useEffect(() => {
    const innings = currentInnings(state);
    if (!lastBall || !innings) return;
    const over = innings.overs.at(-1);
    const score = `${innings.battingTeam} ${innings.runs} for ${innings.wickets}`;
    if (state.result && lastBall.result) setText(state.result.text);
    else if (lastBall.wicket) setText(`Wicket. ${lastBall.wicket.batter} is out. ${score}.`);
    else if (over.complete) setText(`End of over ${over.over}. ${score}.`);
    else if (lastBall.runsBat >= 4) setText(`${lastBall.runsBat === 6 ? 'Six' : 'Four'} by ${lastBall.striker}.`);
  }, [lastBall, state]);
  return <p className="sr" role="status">{text}</p>;
}

export default function Scoreboard({ state, info, status, lastBall, connection }) {
  const innings = currentInnings(state);
  if (!innings) {
    return <section className="board empty-board" aria-label="Scoreboard"><p className="board-title">{info.title}</p><p>This match has not started. The board will light up on the first ball.</p></section>;
  }
  const need = !state.result && chase(innings);
  const previous = state.innings.length > 1 ? state.innings[0] : null;
  const over = innings.overs.at(-1);
  const chance = winChance(state);
  const bowler = innings.bowlers.find((b) => b.name === innings.bowler);
  const flash = lastBall?.wicket ? 'OUT' : lastBall?.runsBat === 6 ? 'SIX' : lastBall?.runsBat === 4 ? 'FOUR' : null;
  const live = status === 'live' && connection === 'live';

  return (
    <section className="board" aria-label="Scoreboard">
      <Announcer state={state} lastBall={lastBall} />
      <div className="board-top">
        <p className="board-title">{innings.battingTeam}</p>
        <span className={`live-mark ${live ? 'on' : ''}`}>{live ? 'Live' : status === 'live' ? 'Waiting for signal' : { completed: 'Finished', paused: 'Paused' }[status] ?? 'Saved'}</span>
      </div>
      <div className="board-score">
        <Plates value={innings.runs} label={`${innings.runs} runs`} />
        <span className="board-for" aria-hidden="true">for</span>
        <Plates value={innings.wickets} label={`for ${innings.wickets} wickets`} />
        <div className="board-figures">
          <span><strong>{formatOvers(innings.legalBalls)}</strong> overs</span>
          <span><strong>{rate(innings.runs, innings.legalBalls).toFixed(2)}</strong> run rate</span>
          {need && <span><strong>{need.requiredRate.toFixed(2)}</strong> required</span>}
        </div>
        {flash && <span key={lastBall.seq} className={`flash flash-${flash.toLowerCase()}`} aria-hidden="true">{flash}</span>}
      </div>
      <p className="board-line">
        {state.result?.text
          ?? (need ? `Need ${need.runs} from ${need.balls} balls. ${previous.battingTeam} made ${previous.runs}/${previous.wickets}.`
            : innings.ended ? `Innings over. ${innings.bowlingTeam} need ${innings.runs + 1} to win.` : `Batting first against ${innings.bowlingTeam}.`)}
      </p>
      {!innings.ended && (
        <dl className="board-players">
          {[innings.striker, innings.nonStriker].map((name, i) => {
            const b = innings.batters.find((x) => x.name === name);
            return b && <div key={name}><dt>{name}{i === 0 && <><span aria-hidden="true"> *</span><span className="sr"> on strike</span></>}</dt><dd>{b.runs} <small>({b.balls})</small></dd></div>;
          })}
          <div className="board-bowler"><dt>{bowler.name}</dt><dd>{bowler.wickets}/{bowler.runs} <small>({formatOvers(bowler.balls)})</small></dd></div>
        </dl>
      )}
      <div className="over-strip">
        <span>Over {over.over}</span>
        <ol aria-label={`Balls in over ${over.over}`}>{over.balls.map((label, i) => <li key={i}><BallDot label={label} /></li>)}</ol>
        <span className="over-total">{over.runs} {over.runs === 1 ? 'run' : 'runs'}{lastBall && over.balls.length > 0 && <span className="sr">, last ball {ballLabel(lastBall)}</span>}</span>
      </div>
      {!state.result && (
        <div className="chance">
          <div className="chance-names"><span>{innings.battingTeam} <strong>{chance}%</strong></span><span><strong>{100 - chance}%</strong> {innings.bowlingTeam}</span></div>
          <div className="chance-bar" aria-hidden="true"><span style={{ width: `${chance}%` }} /></div>
          <small>Win chance, a simple estimate from runs, balls and wickets left</small>
        </div>
      )}
    </section>
  );
}
