import { useState } from 'react';
import { formatOvers, rate } from '../../../shared/scorecard.js';

export default function Scorecard({ state, squads }) {
  const [chosen, setChosen] = useState(null);
  if (!state.innings.length) return <p className="empty">The scorecard fills in once the first ball is bowled.</p>;
  const innings = state.innings.find((i) => i.number === chosen) ?? state.innings.at(-1);
  const extras = innings.extras;
  const totalExtras = extras.wide + extras.noball + extras.bye + extras.legbye;
  const squad = squads?.find((s) => s.name === innings.battingTeam)?.players ?? [];
  const toBat = squad.filter((name) => !innings.batters.some((b) => b.name === name));

  return (
    <>
      {state.innings.length > 1 && (
        <div className="segmented" role="group" aria-label="Innings">
          {state.innings.map((i) => (
            <button key={i.number} type="button" aria-pressed={i === innings} onClick={() => setChosen(i.number)}>{i.battingTeam}</button>
          ))}
        </div>
      )}
      <h2>{innings.battingTeam} <span className="num">{innings.runs}/{innings.wickets}</span> <small>({formatOvers(innings.legalBalls)} overs)</small></h2>
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Batting">
        <table>
          <thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col"><abbr title="Fours">4s</abbr></th><th scope="col"><abbr title="Sixes">6s</abbr></th><th scope="col"><abbr title="Strike rate">SR</abbr></th></tr></thead>
          <tbody>
            {innings.batters.map((b) => (
              <tr key={b.name}>
                <th scope="row">{b.name}<small>{b.out ?? 'not out'}</small></th>
                <td><strong>{b.runs}</strong></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{b.balls ? ((b.runs * 100) / b.balls).toFixed(1) : '-'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><th scope="row">Extras<small>w {extras.wide}, nb {extras.noball}, b {extras.bye}, lb {extras.legbye}</small></th><td>{totalExtras}</td><td colSpan={4} /></tr></tfoot>
        </table>
      </div>
      {toBat.length > 0 && <p className="muted">{innings.ended ? 'Did not bat' : 'Yet to bat'}: {toBat.join(', ')}</p>}
      <div className="table-wrap" tabIndex={0} role="region" aria-label="Bowling">
        <table>
          <thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">M</th><th scope="col">R</th><th scope="col">W</th><th scope="col"><abbr title="Runs per over">Econ</abbr></th></tr></thead>
          <tbody>
            {innings.bowlers.map((b) => (
              <tr key={b.name}><th scope="row">{b.name}</th><td>{formatOvers(b.balls)}</td><td>{b.maidens}</td><td>{b.runs}</td><td><strong>{b.wickets}</strong></td><td>{b.balls ? rate(b.runs, b.balls).toFixed(2) : '-'}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {innings.fallOfWickets.length > 0 && (
        <><h3>Fall of wickets</h3><ol className="fow">{innings.fallOfWickets.map((w) => <li key={w.wicket}><strong>{w.runs}/{w.wicket}</strong> {w.batter} <span className="muted">({w.overs})</span></li>)}</ol></>
      )}
    </>
  );
}
