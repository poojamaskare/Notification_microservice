import { Inject, Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { AppError, ERROR_CODES, Logger } from '@platform/common';
import type { UserDto } from '@platform/contracts';
import { compare, hash } from 'bcryptjs';
import { CONFIG, type UserServiceConfig } from '../../config/configuration';
import type { CreateUserDto } from './dto/create-user.dto';
import type { ListUsersQueryDto } from './dto/list-users.dto';
import { UserEventsPublisher } from './events/user-events.publisher';
import { toUserDto, UsersRepository, type UserRecord } from './users.repository';

/** Postgres unique-violation SQLSTATE. */
const UNIQUE_VIOLATION = '23505';

/**
 * All user business rules live here. Controllers only translate HTTP; the
 * repository only talks SQL; the events publisher only talks NATS.
 */
@Injectable()
export class UsersService implements OnApplicationBootstrap {
  constructor(
    private readonly repository: UsersRepository,
    private readonly events: UserEventsPublisher,
    private readonly logger: Logger,
    @Inject(CONFIG) private readonly config: UserServiceConfig,
  ) {}

  /** Guarantees the operator can log in on a fresh database. */
  async onApplicationBootstrap(): Promise<void> {
    const { email, password, name } = this.config.admin;
    const existing = await this.repository.findByEmail(email);
    if (existing) return;
    await this.repository.upsertAdmin({ name, email, passwordHash: await hash(password, this.config.bcryptRounds) });
    this.logger.info('Seeded administrator account', { email });
  }

  async create(input: CreateUserDto, correlationId?: string): Promise<UserDto> {
    const email = input.email.toLowerCase();

    // Cheap pre-check for a clean 409; the unique index below is what actually
    // makes this safe against two concurrent requests.
    if (await this.repository.findByEmail(email)) {
      throw AppError.conflict(ERROR_CODES.USER_ALREADY_EXISTS, 'A user with this email already exists.');
    }

    let user: UserRecord;
    try {
      user = await this.repository.insert({
        name: input.name,
        email,
        passwordHash: await hash(input.password, this.config.bcryptRounds),
        role: input.role ?? 'USER',
      });
    } catch (error) {
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
        throw AppError.conflict(ERROR_CODES.USER_ALREADY_EXISTS, 'A user with this email already exists.');
      }
      throw error;
    }

    this.logger.info('User created', { userId: user.id, correlationId });

    // Notification delivery is deliberately *not* awaited by the caller: the
    // request returns as soon as the user is durable and the event is in the
    // stream. Everything downstream happens asynchronously.
    try {
      await this.events.publishUserCreated(user, correlationId);
    } catch (error) {
      // ponytail: creation still succeeds if the broker is unreachable — the
      // event is lost. Upgrade path is a transactional outbox table written in
      // the same transaction as the insert and drained by a relay worker.
      this.logger.error('Failed to publish user.created', error, { userId: user.id, correlationId });
    }

    return toUserDto(user);
  }

  async findById(id: string): Promise<UserDto> {
    const user = await this.repository.findById(id);
    if (!user) throw AppError.notFound(ERROR_CODES.USER_NOT_FOUND, 'User not found.');
    return toUserDto(user);
  }

  async list(query: ListUsersQueryDto): Promise<{ users: UserDto[]; total: number }> {
    const { rows, total } = await this.repository.list({
      page: query.page,
      limit: query.limit,
      search: query.search,
      status: query.status,
    });
    return { users: rows.map(toUserDto), total };
  }

  async count(): Promise<number> {
    return this.repository.countAll();
  }

  /**
   * Credential check for the gateway's login flow. Returns the user only on an
   * exact match; the caller cannot distinguish "no such email" from "wrong
   * password", which keeps the endpoint from being a user enumeration oracle.
   */
  async verifyCredentials(email: string, password: string): Promise<UserDto> {
    const user = await this.repository.findByEmail(email);

    if (!user) {
      // Spend comparable time on a dummy hash so response timing does not leak
      // whether the account exists.
      await compare(password, '$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
      throw new AppError(ERROR_CODES.INVALID_CREDENTIALS, 401, 'Invalid email or password.');
    }

    const matches = await compare(password, user.password_hash);
    if (!matches || user.status !== 'ACTIVE') {
      throw new AppError(ERROR_CODES.INVALID_CREDENTIALS, 401, 'Invalid email or password.');
    }

    return toUserDto(user);
  }
}
