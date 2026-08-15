import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AppError, ERROR_CODES } from '@platform/common';
import type { UserRole } from '@platform/contracts';
import type { Request } from 'express';

export const IS_PUBLIC_KEY = 'isPublic';
/** Opt-out marker for the small set of endpoints that must work unauthenticated. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  iat?: number;
  exp?: number;
}

/**
 * Applied globally: every route is authenticated unless explicitly marked
 * `@Public()`. Defaulting to closed means a new endpoint cannot be shipped
 * unprotected by accident.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const header = request.header('authorization');
    if (!header?.startsWith('Bearer ')) {
      throw AppError.unauthorized('A bearer token is required.');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(header.slice(7));
    } catch (error) {
      // Expired vs. malformed is distinguished for the client so the frontend
      // can silently redirect to login instead of showing a hard error.
      const expired = (error as Error)?.name === 'TokenExpiredError';
      throw new AppError(
        ERROR_CODES.UNAUTHORIZED,
        401,
        expired ? 'Your session has expired. Please sign in again.' : 'Invalid authentication token.',
      );
    }

    request.authUser = { sub: payload.sub, email: payload.email, role: payload.role };

    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (requiredRoles?.length && !requiredRoles.includes(payload.role)) {
      throw AppError.forbidden('This action requires elevated privileges.');
    }

    return true;
  }
}
