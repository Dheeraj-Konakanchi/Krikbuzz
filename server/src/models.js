import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const options = { versionKey: false };

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ['fan', 'admin'], default: 'fan' },
  },
  { ...options, timestamps: true },
);

const matchSchema = new Schema(
  {
    _id: String, // readable ids such as "demo"
    title: String,
    venue: String,
    loops: { type: Boolean, default: false }, // starts a new game when one finishes
    running: { type: Boolean, default: false }, // the simulator should be bowling
    teams: [{ _id: false, name: String, short: String, colour: String, players: [String] }],
  },
  { ...options, timestamps: true },
);

// One document per delivery, never edited except for its commentary line.
const ballSchema = new Schema(
  {
    matchId: { type: String, required: true },
    seq: { type: Number, required: true }, // 1, 2, 3 ... per match, never reset
    game: Number, // which run of a looping match
    innings: Number,
    over: Number, // 1-based over number
    ball: Number, // 1-6, repeated after a wide or no-ball
    battingTeam: String,
    bowlingTeam: String,
    striker: String,
    nonStriker: String,
    bowler: String,
    runs: Number,
    runsBat: Number,
    runsExtra: Number,
    extraType: { type: String, enum: ['wide', 'noball', 'bye', 'legbye', null], default: null },
    legal: Boolean,
    freeHit: Boolean,
    wicket: { type: new Schema({ kind: String, batter: String, fielder: String, nextBatter: String }, { _id: false }), default: null },
    length: String,
    shot: String,
    region: String,
    inningsEnd: { type: String, enum: ['all_out', 'overs', 'target', null], default: null },
    result: { type: new Schema({ winner: String, text: String }, { _id: false }), default: null },
    commentary: String,
    commentaryBy: { type: String, enum: ['ai', 'auto'], default: 'auto' },
    ts: Number, // epoch ms when bowled
  },
  options,
);
// Two simulators can never write the same ball: the second insert fails on this index.
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });
ballSchema.index({ matchId: 1, game: 1, seq: 1 });

const predictionSchema = new Schema(
  {
    matchId: String,
    userId: Schema.Types.ObjectId,
    userName: String,
    game: Number,
    innings: Number,
    over: Number,
    bucket: String,
    status: { type: String, enum: ['pending', 'settled', 'void'], default: 'pending' },
    actualRuns: { type: Number, default: null },
    points: { type: Number, default: 0 },
  },
  { ...options, timestamps: true },
);
// One prediction per fan per over, enforced by the database even for simultaneous requests.
predictionSchema.index({ matchId: 1, userId: 1, game: 1, innings: 1, over: 1 }, { unique: true });
predictionSchema.index({ matchId: 1, status: 1, game: 1 });

const chatSchema = new Schema(
  {
    matchId: String,
    userId: Schema.Types.ObjectId,
    userName: String,
    text: String,
    createdAt: { type: Date, default: Date.now, expires: '30d' },
  },
  options,
);
chatSchema.index({ matchId: 1, createdAt: -1 });

const summarySchema = new Schema(
  {
    matchId: String,
    game: Number,
    innings: Number,
    battingTeam: String,
    score: String,
    summary: String,
    highlights: [String],
    by: { type: String, enum: ['ai', 'auto'] },
  },
  { ...options, timestamps: true },
);
summarySchema.index({ matchId: 1, game: -1, innings: -1 }, { unique: true });

const pushSchema = new Schema(
  {
    matchId: String,
    userId: Schema.Types.ObjectId,
    endpoint: { type: String, unique: true },
    keys: { p256dh: String, auth: String },
    expiresAt: { type: Date, expires: 0 }, // the demo never ends, so alerts must
  },
  options,
);

const allowanceSchema = new Schema({ _id: String, hits: [Number], expiresAt: { type: Date, expires: 0 } }, options);
const leaseSchema = new Schema({ _id: String, owner: String, expiresAt: Date }, options);
const settingSchema = new Schema({ _id: String, value: Schema.Types.Mixed }, options);

export const User = model('User', userSchema);
export const Match = model('Match', matchSchema);
export const Ball = model('Ball', ballSchema);
export const Prediction = model('Prediction', predictionSchema);
export const ChatMessage = model('ChatMessage', chatSchema);
export const Summary = model('Summary', summarySchema);
export const PushSubscription = model('PushSubscription', pushSchema);
export const ChatAllowance = model('ChatAllowance', allowanceSchema);
export const Lease = model('Lease', leaseSchema);
export const Setting = model('Setting', settingSchema);
export const allModels = [User, Match, Ball, Prediction, ChatMessage, Summary, PushSubscription, ChatAllowance, Lease, Setting];
