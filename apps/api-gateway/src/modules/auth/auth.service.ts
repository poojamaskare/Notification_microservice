import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AppError, ERROR_CODES, Logger } from '@platform/common';
import type { UserDto } from '@platform/contracts';
import { CONFIG, type GatewayConfig } from '../../config/configuration';
import { ServiceClient, USER_SERVICE_CLIENT } from '../../infrastructure/service-client';

export interface LoginResult {
  accessToken: string;
  expiresIn: string;
  user: UserDto;
}

/**
 * The gateway authenticates but does not store credentials: the User Service
 * owns the password hashes and is the only component that can verify them. The
 * gateway's job is to mint and later verify the JWT.
 */
@Injectable()
export class AuthService {
  constructor(
    @Inject(USER_SERVICE_CLIENT) private readonly userService: ServiceClient,
    private readonly jwt: JwtService,
    private readonly logger: Logger,
    @Inject(CONFIG) private readonly config: GatewayConfig,
  ) {}

  async login(email: string, password: string, requestId?: string): Promise<LoginResult> {
    let user: UserDto;
    try {
      const result = await this.userService.call<UserDto>({
        method: 'POST',
        path: '/users/verify-credentials',
        body: { email, password },
        requestId,
      });
      user = result.data;
    } catch (error) {
      if (error instanceof AppError && error.status === 401) {
        this.logger.warn('Failed login attempt', { email, requestId });
        // Deliberately identical message for unknown email and wrong password.
        throw new AppError(ERROR_CODES.INVALID_CREDENTIALS, 401, 'Invalid email or password.');
      }
      throw error;
    }

    const accessToken = await this.jwt.signAsync({ sub: user.id, email: user.email, role: user.role });
    this.logger.info('Login succeeded', { userId: user.id, requestId });

    return { accessToken, expiresIn: this.config.jwt.expiresIn, user };
  }
}
