import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ok } from '@platform/common';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { Public } from './jwt-auth.guard';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  // Login is the classic brute-force target, so it gets a much tighter budget
  // than the global limit.
  @Throttle({ default: { limit: Number(process.env.AUTH_RATE_LIMIT_MAX ?? 10), ttl: 60_000 } })
  @ApiOperation({ summary: 'Exchange email and password for a JWT' })
  @ApiResponse({ status: 200, description: 'Authenticated.' })
  @ApiResponse({ status: 401, description: 'Invalid credentials.' })
  @ApiResponse({ status: 429, description: 'Too many login attempts.' })
  async login(@Body() body: LoginDto, @Req() req: Request) {
    return ok(await this.auth.login(body.email, body.password, req.requestId));
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Return the identity encoded in the current token' })
  me(@Req() req: Request) {
    return ok(req.authUser);
  }
}
