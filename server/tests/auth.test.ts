import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RefreshToken } from '../src/models/RefreshToken.js';
import { User } from '../src/models/User.js';
import { app, auth, connectTestDb, createUser, disconnectTestDb, request } from './helpers.js';

beforeAll(() => connectTestDb('auth'));
afterAll(() => disconnectTestDb());

function cookieFrom(res: request.Response): string {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  const c = raw?.find((x) => x.startsWith('lap_rt='));
  if (!c) throw new Error('no refresh cookie');
  return c.split(';')[0];
}

describe('auth', () => {
  it('registers with a hashed password and an httpOnly refresh cookie', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'Nia Shah', email: 'nia@test.dev', password: 'Secret123' });
    expect(res.status).toBe(201);
    expect(res.body.accessToken).toBeTypeOf('string');
    expect(res.body.user.email).toBe('nia@test.dev');
    expect(res.body.user.passwordHash).toBeUndefined();
    const setCookie = (res.headers['set-cookie'] as unknown as string[]).join(';');
    expect(setCookie).toMatch(/lap_rt=/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Path=\/api\/auth/);
    const stored = await User.findOne({ email: 'nia@test.dev' }).select('+passwordHash').lean();
    expect(stored?.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(stored?.passwordHash).not.toContain('Secret123');
  });

  it('rejects weak passwords and duplicate emails', async () => {
    expect((await request(app).post('/api/auth/register').send({ name: 'X Y', email: 'weak@test.dev', password: 'short' })).status).toBe(400);
    const dup = await request(app).post('/api/auth/register').send({ name: 'Nia Two', email: 'NIA@test.dev', password: 'Secret123' });
    expect(dup.status).toBe(409);
  });

  it('logs in with the right password only, with a generic error', async () => {
    const bad = await request(app).post('/api/auth/login').send({ email: 'nia@test.dev', password: 'Wrong1234' });
    expect(bad.status).toBe(401);
    expect(bad.body.error.message).toBe('Invalid email or password.');
    const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@test.dev', password: 'Wrong1234' });
    expect(unknown.body.error.message).toBe('Invalid email or password.');
    const ok = await request(app).post('/api/auth/login').send({ email: 'nia@test.dev', password: 'Secret123' });
    expect(ok.status).toBe(200);
  });

  it('protects routes and rejects tampered tokens', async () => {
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set(auth('abc.def.ghi'))).status).toBe(401);
    const { token } = await createUser();
    expect((await request(app).get('/api/auth/me').set(auth(token))).status).toBe(200);
  });

  it('rotates refresh tokens and revokes the family when an old token is replayed', async () => {
    const login = await request(app).post('/api/auth/login').send({ email: 'nia@test.dev', password: 'Secret123' });
    const first = cookieFrom(login);
    const r1 = await request(app).post('/api/auth/refresh').set('Cookie', first);
    expect(r1.status).toBe(200);
    const second = cookieFrom(r1);
    expect(second).not.toBe(first);

    // Replaying the first token outside the grace window = theft signal.
    await RefreshToken.updateMany({ usedAt: { $ne: null } }, { $set: { usedAt: new Date(Date.now() - 60_000) } });
    const replay = await request(app).post('/api/auth/refresh').set('Cookie', first);
    expect(replay.status).toBe(401);
    // ...and the whole family, including the newest token, is now dead.
    const after = await request(app).post('/api/auth/refresh').set('Cookie', second);
    expect(after.status).toBe(401);
  });

  it('logout revokes the session', async () => {
    const login = await request(app).post('/api/auth/login').send({ email: 'nia@test.dev', password: 'Secret123' });
    const c = cookieFrom(login);
    expect((await request(app).post('/api/auth/logout').set('Cookie', c)).status).toBe(204);
    expect((await request(app).post('/api/auth/refresh').set('Cookie', c)).status).toBe(401);
  });

  it('suspended users cannot log in', async () => {
    const { user, password } = await createUser({ status: 'suspended' });
    const res = await request(app).post('/api/auth/login').send({ email: user.email, password });
    expect(res.status).toBe(403);
  });

  it('strips NoSQL operator injection from bodies', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: { $gt: '' }, password: { $gt: '' } });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/stack/i);
  });
});
