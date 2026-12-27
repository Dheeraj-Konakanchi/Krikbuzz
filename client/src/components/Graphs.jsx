import { useState } from 'react';
import { OVERS_PER_INNINGS } from '../../../shared/scorecard.js';

const W = 640;
const H = 260;
const PAD = { left: 36, right: 12, top: 12, bottom: 26 };
const x = (over) => PAD.left + (over / OVERS_PER_INNINGS) * (W - PAD.left - PAD.right);

function Frame({ label, max, step, children, onOver, over }) {
  const y = (runs) => H - PAD.bottom - (runs / max) * (H - PAD.top - PAD.bottom);
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
  const move = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = (((event.clientX - box.left) / box.width) * W - PAD.left) / (W - PAD.left - PAD.right);
    onOver(Math.min(OVERS_PER_INNINGS, Math.max(1, Math.ceil(at * OVERS_PER_INNINGS))));
  };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} onPointerMove={move} onPointerDown={move} onPointerLeave={() => onOver(null)}>
      {ticks.map((t) => <g key={t}><line className="grid" x1={PAD.left} x2={W - PAD.right} y1={y(t)} y2={y(t)} /><text x={PAD.left - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
      {[5, 10, 15, 20].map((o) => <text key={o} x={x(o)} y={H - 8} textAnchor={o === 20 ? 'end' : 'middle'}>{o}</text>)}
      {over && <rect className="cursor" x={x(over - 1)} width={x(1) - x(0)} y={PAD.top} height={H - PAD.top - PAD.bottom} />}
      {children(y)}
    </svg>
  );
}

export default function Graphs({ state }) {
  const [over, setOver] = useState(null);
  if (!state.innings.length) return <p className="empty">Graphs appear after the first over.</p>;
  const series = state.innings.map((innings) => {
    let total = 0;
    return { name: innings.battingTeam, overs: innings.overs.map((o) => { total += o.runs; return { ...o, total }; }) };
  });
  const highest = Math.max(50, ...series.map((s) => s.overs.at(-1)?.total ?? 0));
  const maxTotal = Math.ceil(highest / 50) * 50;
  const maxOver = Math.ceil(Math.max(10, ...series.flatMap((s) => s.overs.map((o) => o.runs))) / 5) * 5;
  const barWidth = Math.min(12, (x(1) - x(0) - 4) / series.length - 2);

  return (
    <div className="graphs">
      <div className="legend">
        {series.map((s, i) => <span key={s.name}><i className={`key s${i + 1}`} />{s.name}</span>)}
        <span className="reading" aria-hidden="true">{over
          ? `Over ${over}: ${series.map((s) => s.overs[over - 1]).map((o) => (o ? `${o.total} (+${o.runs}${o.wickets ? `, ${o.wickets}W` : ''})` : 'not bowled')).join(' v ')}`
          : 'Point at an over for details'}</span>
      </div>
      <h3>Total by over</h3>
      <Frame label="Line chart of total runs after each over for both teams. The table below has the numbers." max={maxTotal} step={50} over={over} onOver={setOver}>
        {(y) => series.map((s, i) => (
          <g key={s.name}>
            <polyline className={`line s${i + 1}`} points={[[0, 0], ...s.overs.map((o) => [o.over, o.total])].map(([o, r]) => `${x(o)},${y(r)}`).join(' ')} />
            {s.overs.filter((o) => o.wickets).map((o) => <circle key={o.over} className={`mark s${i + 1}`} cx={x(o.over)} cy={y(o.total)} r="4.5" />)}
          </g>
        ))}
      </Frame>
      <p className="muted">Dots mark overs with a wicket.</p>
      <h3>Runs in each over</h3>
      <Frame label="Bar chart of runs scored in each over for both teams. The table below has the numbers." max={maxOver} step={5} over={over} onOver={setOver}>
        {(y) => series.map((s, i) => s.overs.map((o) => (
          <rect key={`${s.name}${o.over}`} className={`bar s${i + 1}`} rx="2" width={barWidth}
            x={(x(o.over - 1) + x(o.over)) / 2 - (series.length * (barWidth + 2)) / 2 + i * (barWidth + 2)} y={y(o.runs)} height={y(0) - y(o.runs)} />
        )))}
      </Frame>
      <details>
        <summary>Show the numbers as a table</summary>
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">Over</th>{series.map((s) => <th scope="col" key={s.name}>{s.name}</th>)}</tr></thead>
          <tbody>{Array.from({ length: Math.max(...series.map((s) => s.overs.length)) }, (_, n) => (
            <tr key={n}><th scope="row">{n + 1}</th>{series.map((s) => <td key={s.name}>{s.overs[n] ? `${s.overs[n].total} (+${s.overs[n].runs})` : '-'}</td>)}</tr>
          ))}</tbody>
        </table></div>
      </details>
    </div>
  );
}
