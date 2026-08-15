import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ok, paginated } from '@platform/common';
import type { Request } from 'express';
import { CreateUserDto } from './dto/create-user.dto';
import { ListUsersQueryDto } from './dto/list-users.dto';
import { VerifyCredentialsDto } from './dto/verify-credentials.dto';
import { UsersService } from './users.service';

/**
 * Internal HTTP surface, reachable only from the API Gateway (see
 * InternalApiKeyGuard). Controllers contain no business logic.
 */
@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post()
  @ApiOperation({ summary: 'Create a user and publish user.created' })
  @ApiResponse({ status: 201, description: 'User created.' })
  @ApiResponse({ status: 409, description: 'Email already registered.' })
  async create(@Body() body: CreateUserDto, @Req() req: Request) {
    return ok(await this.users.create(body, req.requestId));
  }

  @Get()
  @ApiOperation({ summary: 'List users (paginated)' })
  async list(@Query() query: ListUsersQueryDto) {
    const { users, total } = await this.users.list(query);
    return paginated(users, query.page, query.limit, total);
  }

  @Get('count')
  @ApiOperation({ summary: 'Total user count, for dashboard metrics' })
  async count() {
    return ok({ total: await this.users.count() });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Fetch a single user' })
  @ApiResponse({ status: 404, description: 'User not found.' })
  async findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return ok(await this.users.findById(id));
  }

  @Post('verify-credentials')
  @HttpCode(200)
  @ApiOperation({ summary: 'Validate an email/password pair (gateway login flow)' })
  @ApiResponse({ status: 401, description: 'Invalid credentials.' })
  async verify(@Body() body: VerifyCredentialsDto) {
    return ok(await this.users.verifyCredentials(body.email, body.password));
  }
}
