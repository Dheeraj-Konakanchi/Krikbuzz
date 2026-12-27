import bcrypt from 'bcryptjs';
import { applyBall, emptyState } from '../../shared/scorecard.js';
import { describe } from './ai/commentary.js';
import { plainSummary, summaryFacts } from './ai/summary.js';
import { nextBall } from './engine/simulator.js';
import { Ball, Match, Summary, User } from './models.js';

// Teams and players are invented. Batting order; index 2 keeps wicket, the last six bowl.
const MUMBAI = {
  name: 'Mumbai Mariners', short: 'MUM', colour: '#1c5fd4',
  players: ['Arjun Wagle', 'Kabir Sethna', 'Rohan Parab', 'Dev Malhotra', 'Ishaan Kotak', 'Neel Bhosale', 'Zaid Merchant', 'Yash Tandel', 'Omkar Gawde', 'Farhan Shaikh', 'Tejas Pawle'],
};
const CHENNAI = {
  name: 'Chennai Chargers', short: 'CHE', colour: '#c77700',
  players: ['Karthik Raghavan', 'Surya Narayan', 'Vignesh Mani', 'Aditya Selvam', 'Pranav Iyengar', 'Harish Kumaran', 'Ashwath Balan', 'Dinesh Pandiyan', 'Naveen Perumal', 'Imran Basha', 'Gokul Anbu'],
};
const DELHI = {
  name: 'Delhi Dynamos', short: 'DEL', colour: '#b3263a',
  players: ['Shaurya Bedi', 'Manav Chhabra', 'Lakshay Dagar', 'Veer Ahlawat', 'Rudra Khurana', 'Parth Solanki', 'Aman Dhillon', 'Nikhil Rathee', 'Sahil Tomar', 'Bilal Qureshi', 'Mohit Yadav'],
};
const KOLKATA = {
  name: 'Kolkata Comets', short: 'KOL', colour: '#6a3fb5',
  players: ['Anirban Sen', 'Ritwik Ghosh', 'Sourav Lahiri', 'Debjit Pal', 'Tanmay Bose', 'Rehan Mondal', 'Subhajit Das', 'Akash Mitra', 'Joy Banik', 'Wasim Molla', 'Kunal Hazra'],
};

const MATCHES = [
  { _id: 'demo', title: 'Mumbai Mariners v Chennai Chargers', venue: 'Marine Drive Oval, Mumbai', loops: true, running: true, teams: [MUMBAI, CHENNAI] },
  { _id: 'derby', title: 'Delhi Dynamos v Kolkata Comets', venue: 'Yamuna Stadium, Delhi', teams: [DELHI, KOLKATA] },
  { _id: 'opener', title: 'Chennai Chargers v Delhi Dynamos', venue: 'Coromandel Ground, Chennai', teams: [CHENNAI, DELHI] },
];

/** Plays a whole game at once so there is a finished match to browse. */
async function playFinishedMatch(match) {
  if (await Ball.exists({ matchId: match._id })) return;
  const state = emptyState();
  const balls = [];
  const summaries = [];
  while (!state.result) {
    const ball = { matchId: match._id, seq: state.seq + 1, ...nextBall(match, state), commentaryBy: 'auto' };
    ball.commentary = describe(ball);
    applyBall(state, ball);
    balls.push(ball);
    if (ball.inningsEnd) {
      const innings = state.innings.at(-1);
      summaries.push({
        matchId: match._id, game: 1, innings: innings.number, battingTeam: innings.battingTeam,
        score: `${innings.runs}/${innings.wickets}`, ...plainSummary(summaryFacts(state, innings)), by: 'auto',
      });
    }
  }
  const start = Date.now() - 24 * 3600_000;
  await Ball.insertMany(balls.map((ball, index) => ({ ...ball, ts: start + index * 40_000 })));
  await Summary.insertMany(summaries);
}

export async function seed() {
  // Test logins for reviewers. Override them with these variables on a real deployment.
  const accounts = [
    { email: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live', password: process.env.ADMIN_PASSWORD || 'Admin@12345', name: 'Match Admin', role: 'admin' },
    { email: process.env.FAN_EMAIL || 'fan@krikbuzz.live', password: process.env.FAN_PASSWORD || 'Fan@12345', name: 'Demo Fan', role: 'fan' },
  ];
  for (const { password, email, ...rest } of accounts) {
    if (await User.exists({ email: email.toLowerCase() })) continue;
    const passwordHash = await bcrypt.hash(password, 10);
    await User.updateOne({ email: email.toLowerCase() }, { $setOnInsert: { ...rest, passwordHash } }, { upsert: true });
  }
  for (const { _id, ...match } of MATCHES) {
    await Match.updateOne({ _id }, { $setOnInsert: match }, { upsert: true });
  }
  await playFinishedMatch(MATCHES[2]);
}
