import { AppError, Logger } from '@platform/common';
import { hash } from 'bcryptjs';
import type { UserServiceConfig } from '../../config/configuration';
import type { UserEventsPublisher } from './events/user-events.publisher';
import type { UserRecord, UsersRepository } from './users.repository';
import { UsersService } from './users.service';

const config = {
  admin: { email: 'admin@example.com', password: 'Admin123!', name: 'Admin' },
  bcryptRounds: 4, // keep the suite fast; production value comes from env
} as UserServiceConfig;

const silentLogger = new Logger('test', 'error');

function makeRecord(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Pooja',
    email: 'pooja@example.com',
    password_hash: 'hash',
    role: 'USER',
    status: 'ACTIVE',
    created_at: new Date('2024-01-01T00:00:00Z'),
    updated_at: new Date('2024-01-01T00:00:00Z'),
    ...overrides,
  };
}

function setup(repoOverrides: Partial<jest.Mocked<UsersRepository>> = {}) {
  const repository = {
    findByEmail: jest.fn().mockResolvedValue(null),
    findById: jest.fn().mockResolvedValue(null),
    insert: jest.fn().mockImplementation(async (input) => makeRecord({ name: input.name, email: input.email })),
    list: jest.fn().mockResolvedValue({ rows: [], total: 0 }),
    countAll: jest.fn().mockResolvedValue(0),
    upsertAdmin: jest.fn().mockResolvedValue(makeRecord()),
    ...repoOverrides,
  } as unknown as jest.Mocked<UsersRepository>;

  const events = { publishUserCreated: jest.fn().mockResolvedValue(undefined) } as unknown as jest.Mocked<UserEventsPublisher>;
  return { repository, events, service: new UsersService(repository, events, silentLogger, config) };
}

describe('UsersService.create', () => {
  it('hashes the password and never returns it', async () => {
    const { service, repository } = setup();

    const user = await service.create({ name: 'Pooja', email: 'pooja@example.com', password: 'Str0ngPassw0rd' });

    const stored = (repository.insert as jest.Mock).mock.calls[0][0];
    expect(stored.passwordHash).not.toBe('Str0ngPassw0rd');
    expect(stored.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(user).not.toHaveProperty('password');
    expect(user).not.toHaveProperty('passwordHash');
  });

  it('lower-cases the email so logins are case-insensitive', async () => {
    const { service, repository } = setup();
    await service.create({ name: 'Pooja', email: 'Pooja@Example.COM', password: 'Str0ngPassw0rd' });
    expect((repository.insert as jest.Mock).mock.calls[0][0].email).toBe('pooja@example.com');
  });

  it('rejects a duplicate email with USER_ALREADY_EXISTS / 409', async () => {
    const { service } = setup({ findByEmail: jest.fn().mockResolvedValue(makeRecord()) as never });

    await expect(service.create({ name: 'Pooja', email: 'pooja@example.com', password: 'Str0ngPassw0rd' })).rejects.toMatchObject(
      { code: 'USER_ALREADY_EXISTS', status: 409 },
    );
  });

  it('maps a concurrent unique-violation to 409 rather than 500', async () => {
    const { service } = setup({
      insert: jest.fn().mockRejectedValue(Object.assign(new Error('duplicate key'), { code: '23505' })) as never,
    });

    await expect(service.create({ name: 'Pooja', email: 'pooja@example.com', password: 'Str0ngPassw0rd' })).rejects.toMatchObject(
      { code: 'USER_ALREADY_EXISTS', status: 409 },
    );
  });

  it('publishes user.created with the request correlation id', async () => {
    const { service, events } = setup();
    await service.create({ name: 'Pooja', email: 'pooja@example.com', password: 'Str0ngPassw0rd' }, 'req-abc');
    expect(events.publishUserCreated).toHaveBeenCalledWith(expect.objectContaining({ email: 'pooja@example.com' }), 'req-abc');
  });

  it('still succeeds when the broker is unreachable (creation is not blocked on messaging)', async () => {
    const { service, events } = setup();
    (events.publishUserCreated as jest.Mock).mockRejectedValue(new Error('NATS down'));

    await expect(service.create({ name: 'Pooja', email: 'pooja@example.com', password: 'Str0ngPassw0rd' })).resolves.toMatchObject({
      email: 'pooja@example.com',
    });
  });
});

describe('UsersService.verifyCredentials', () => {
  it('returns the user for a correct password', async () => {
    const password_hash = await hash('Str0ngPassw0rd', 4);
    const { service } = setup({ findByEmail: jest.fn().mockResolvedValue(makeRecord({ password_hash })) as never });

    await expect(service.verifyCredentials('pooja@example.com', 'Str0ngPassw0rd')).resolves.toMatchObject({
      email: 'pooja@example.com',
    });
  });

  it('rejects a wrong password', async () => {
    const password_hash = await hash('Str0ngPassw0rd', 4);
    const { service } = setup({ findByEmail: jest.fn().mockResolvedValue(makeRecord({ password_hash })) as never });

    await expect(service.verifyCredentials('pooja@example.com', 'wrong')).rejects.toMatchObject({ status: 401 });
  });

  it('gives an unknown email the same error as a wrong password (no user enumeration)', async () => {
    const { service } = setup();
    await expect(service.verifyCredentials('nobody@example.com', 'whatever')).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
    });
  });

  it('refuses inactive accounts', async () => {
    const password_hash = await hash('Str0ngPassw0rd', 4);
    const { service } = setup({
      findByEmail: jest.fn().mockResolvedValue(makeRecord({ password_hash, status: 'INACTIVE' })) as never,
    });

    await expect(service.verifyCredentials('pooja@example.com', 'Str0ngPassw0rd')).rejects.toBeInstanceOf(AppError);
  });
});

describe('UsersService.findById', () => {
  it('raises USER_NOT_FOUND / 404 for an unknown id', async () => {
    const { service } = setup();
    await expect(service.findById('22222222-2222-4222-8222-222222222222')).rejects.toMatchObject({
      code: 'USER_NOT_FOUND',
      status: 404,
    });
  });
});
