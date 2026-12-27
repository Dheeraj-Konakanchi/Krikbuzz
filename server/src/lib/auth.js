import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { User } from '../models.js';
import { HttpError } from './errors.js';

export const signToken = (user) => jwt.sign({}, config.jwtSecret, { subject: String(user._id), expiresIn: '7d', algorithm: 'HS256' });
export const publicUser = (user) => ({ id: String(user._id), email: user.email, name: user.name, role: user.role });

/** Requires a valid Bearer token. The role is read from the database, never from the token. */
export async function requireUser(req, res, next) {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) throw new HttpError(401, 'unauthenticated', 'Log in first');
  let id;
  try {
    id = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }).sub;
  } catch {
    throw new HttpError(401, 'invalid_token', 'Your session has expired. Log in again');
  }
  req.user = await User.findById(id).lean();
  if (!req.user) throw new HttpError(401, 'invalid_token', 'This account no longer exists');
  next();
}

export const requireAdmin = [requireUser, (req, res, next) => {
  if (req.user.role !== 'admin') throw new HttpError(403, 'forbidden', 'Only an admin can do this');
  next();
}];
