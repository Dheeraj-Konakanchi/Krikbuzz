import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { hasAbuse } from '../ai/moderation.js';
import { publicUser, requireUser, signToken } from '../lib/auth.js';
import { HttpError, isDuplicateKey, parse } from '../lib/errors.js';
import { User } from '../models.js';

const limited = { error: 'Too many attempts. Wait a few minutes and try again', code: 'rate_limited' };
const signupLimit = rateLimit({ windowMs: 10 * 60_000, limit: 300, message: limited, standardHeaders: true, legacyHeaders: false });
// Guessing is limited per account and address; successful logins are not counted.
const loginLimit = rateLimit({
  windowMs: 10 * 60_000, limit: 100, message: limited, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: true,
});

const email = z.string('Enter your email').trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address'));
// bcrypt reads only the first 72 bytes, so a longer password would be silently cut.
const password = z.string('Enter a password').min(8, 'Use at least 8 characters')
  .refine((p) => Buffer.byteLength(p) <= 72, 'Use at most 72 characters');
const signupBody = z.object({ email, password, name: z.string('Enter your name').trim().min(1, 'Enter your name').max(40) });
const loginBody = z.object({ email, password: z.string('Enter your password').min(1).max(200) });

// Compared when the email is unknown, so both failures take the same time.
const DUMMY_HASH = bcrypt.hashSync('no such user', 10);

export const authRouter = Router();

authRouter.post('/signup', signupLimit, async (req, res) => {
  const body = parse(signupBody, req.body); // unknown fields such as "role" are dropped here
  if (hasAbuse(body.name)) throw new HttpError(422, 'name_rejected', 'Choose a different name');
  try {
    const user = await User.create({ email: body.email, name: body.name, passwordHash: await bcrypt.hash(body.password, 10), role: 'fan' });
    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  } catch (error) {
    if (isDuplicateKey(error)) throw new HttpError(409, 'email_taken', 'That email already has an account. Log in instead');
    throw error;
  }
});

authRouter.post('/login', loginLimit, async (req, res) => {
  const body = parse(loginBody, req.body);
  const user = await User.findOne({ email: body.email }).select('+passwordHash').lean();
  const correct = await bcrypt.compare(body.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !correct) throw new HttpError(401, 'wrong_credentials', 'Email or password is wrong');
  res.json({ token: signToken(user), user: publicUser(user) });
});

authRouter.get('/me', requireUser, (req, res) => res.json({ user: publicUser(req.user) }));
