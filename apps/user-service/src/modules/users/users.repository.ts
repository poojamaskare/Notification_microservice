import { Injectable } from '@nestjs/common';
import type { UserDto, UserRole, UserStatus } from '@platform/contracts';
import { DatabaseService } from '../../infrastructure/database/database.service';

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  status: UserStatus;
  created_at: Date;
  updated_at: Date;
}

/** Maps a row to the public representation — `password_hash` never leaves here. */
export function toUserDto(row: UserRecord): UserDto {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export interface ListUsersFilter {
  page: number;
  limit: number;
  search?: string;
  status?: UserStatus;
}

/** All SQL touching `users` lives here; services never write queries. */
@Injectable()
export class UsersRepository {
  constructor(private readonly db: DatabaseService) {}

  async insert(input: {
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<UserRecord> {
    const rows = await this.db.query<UserRecord>(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [input.name, input.email, input.passwordHash, input.role],
    );
    return rows[0];
  }

  async findById(id: string): Promise<UserRecord | null> {
    const rows = await this.db.query<UserRecord>('SELECT * FROM users WHERE id = $1', [id]);
    return rows[0] ?? null;
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const rows = await this.db.query<UserRecord>('SELECT * FROM users WHERE email = $1', [email.toLowerCase()]);
    return rows[0] ?? null;
  }

  /**
   * One round trip for the page plus one for the count. `count(*) OVER ()` would
   * fold them together but forces the planner to scan every match, which is the
   * wrong trade once the table is large.
   */
  async list(filter: ListUsersFilter): Promise<{ rows: UserRecord[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.search) {
      params.push(`%${filter.search.toLowerCase()}%`);
      conditions.push(`(LOWER(name) LIKE $${params.length} OR email LIKE $${params.length})`);
    }
    if (filter.status) {
      params.push(filter.status);
      conditions.push(`status = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const [{ count }] = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM users ${where}`,
      params,
    );

    const offset = (filter.page - 1) * filter.limit;
    const rows = await this.db.query<UserRecord>(
      `SELECT * FROM users ${where}
       ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, filter.limit, offset],
    );

    return { rows, total: Number(count) };
  }

  async countAll(): Promise<number> {
    const [{ count }] = await this.db.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM users');
    return Number(count);
  }

  /** Used once at boot to guarantee an administrator exists. */
  async upsertAdmin(input: { name: string; email: string; passwordHash: string }): Promise<UserRecord> {
    const rows = await this.db.query<UserRecord>(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'ADMIN')
       ON CONFLICT (email) DO UPDATE SET role = 'ADMIN'
       RETURNING *`,
      [input.name, input.email, input.passwordHash],
    );
    return rows[0];
  }
}
