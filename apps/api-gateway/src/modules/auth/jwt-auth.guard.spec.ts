import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { IS_PUBLIC_KEY, JwtAuthGuard, ROLES_KEY } from './jwt-auth.guard';

const SECRET = 'test-secret-that-is-at-least-32-characters-long';

const jwt = new JwtService({
  secret: SECRET,
  signOptions: { expiresIn: '1h', issuer: 'api-gateway' },
  verifyOptions: { issuer: 'api-gateway' },
});

interface FakeRequest {
  header(name: string): string | undefined;
  authUser?: unknown;
}

function contextFor(authorization?: string): { context: ExecutionContext; request: FakeRequest } {
  const request: FakeRequest = {
    header: (name: string) => (name.toLowerCase() === 'authorization' ? authorization : undefined),
  };
  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => () => undefined,
    getClass: () => class {},
  } as unknown as ExecutionContext;
  return { context, request };
}

function guardWith(metadata: Record<string, unknown> = {}) {
  const reflector = {
    getAllAndOverride: (key: string) => metadata[key],
  } as unknown as Reflector;
  return new JwtAuthGuard(jwt, reflector);
}

describe('JwtAuthGuard', () => {
  it('accepts a valid token and attaches the identity to the request', async () => {
    const token = await jwt.signAsync({ sub: 'user-1', email: 'a@b.com', role: 'ADMIN' });
    const { context, request } = contextFor(`Bearer ${token}`);

    await expect(guardWith().canActivate(context)).resolves.toBe(true);
    expect(request.authUser).toMatchObject({ sub: 'user-1', role: 'ADMIN' });
  });

  it('rejects a request with no Authorization header (401)', async () => {
    await expect(guardWith().canActivate(contextFor().context)).rejects.toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
    });
  });

  it('rejects a token signed with a different secret (401)', async () => {
    const forged = new JwtService({ secret: 'a-completely-different-secret-value-here', signOptions: { issuer: 'api-gateway' } });
    const token = await forged.signAsync({ sub: 'user-1', email: 'a@b.com', role: 'ADMIN' });

    await expect(guardWith().canActivate(contextFor(`Bearer ${token}`).context)).rejects.toMatchObject({ status: 401 });
  });

  it('rejects an expired token with a session-expired message', async () => {
    const token = await jwt.signAsync({ sub: 'user-1', email: 'a@b.com', role: 'ADMIN' }, { expiresIn: '-1s' });

    await expect(guardWith().canActivate(contextFor(`Bearer ${token}`).context)).rejects.toMatchObject({
      status: 401,
      message: expect.stringContaining('expired'),
    });
  });

  it('rejects a malformed bearer value (401)', async () => {
    await expect(guardWith().canActivate(contextFor('Bearer not.a.jwt').context)).rejects.toMatchObject({ status: 401 });
  });

  it('lets @Public() routes through without a token', async () => {
    await expect(guardWith({ [IS_PUBLIC_KEY]: true }).canActivate(contextFor().context)).resolves.toBe(true);
  });

  it('returns 403 — not 401 — when the role is insufficient', async () => {
    const token = await jwt.signAsync({ sub: 'user-1', email: 'a@b.com', role: 'USER' });

    await expect(
      guardWith({ [ROLES_KEY]: ['ADMIN'] }).canActivate(contextFor(`Bearer ${token}`).context),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
  });

  it('allows a matching role', async () => {
    const token = await jwt.signAsync({ sub: 'user-1', email: 'a@b.com', role: 'ADMIN' });

    await expect(guardWith({ [ROLES_KEY]: ['ADMIN'] }).canActivate(contextFor(`Bearer ${token}`).context)).resolves.toBe(
      true,
    );
  });
});
