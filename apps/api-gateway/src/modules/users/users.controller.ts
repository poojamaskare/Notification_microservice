import { Body, Controller, Get, Inject, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ok, paginated } from '@platform/common';
import type { NotificationDto, UserDto } from '@platform/contracts';
import type { Request } from 'express';
import { ServiceClient, NOTIFICATION_SERVICE_CLIENT, USER_SERVICE_CLIENT } from '../../infrastructure/service-client';
import { Roles } from '../auth/jwt-auth.guard';
import { CreateUserDto, ListUsersQueryDto } from './dto/user.dto';
import { ListNotificationsQueryDto } from '../notifications/dto/notification.dto';

/**
 * Public user routes. The gateway authenticates, validates and forwards — it
 * holds no user state of its own.
 */
@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(
    @Inject(USER_SERVICE_CLIENT) private readonly userService: ServiceClient,
    @Inject(NOTIFICATION_SERVICE_CLIENT) private readonly notificationService: ServiceClient,
  ) {}

  @Post()
  @Roles('ADMIN')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Create a user',
    description:
      'Returns as soon as the user is persisted and the user.created event is published. ' +
      'Welcome-notification delivery happens asynchronously and is not awaited.',
  })
  @ApiResponse({ status: 201, description: 'User created.' })
  @ApiResponse({ status: 409, description: 'A user with this email already exists.' })
  async create(@Body() body: CreateUserDto, @Req() req: Request) {
    const { data } = await this.userService.call<UserDto>({
      method: 'POST',
      path: '/users',
      body,
      requestId: req.requestId,
    });
    return ok(data);
  }

  @Get()
  @ApiOperation({ summary: 'List users (paginated)' })
  async list(@Query() query: ListUsersQueryDto, @Req() req: Request) {
    const { data, pagination } = await this.userService.call<UserDto[]>({
      path: '/users',
      query: { ...query },
      requestId: req.requestId,
    });
    return paginated(data, pagination?.page ?? query.page, pagination?.limit ?? query.limit, pagination?.total ?? data.length);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Fetch a single user' })
  @ApiResponse({ status: 404, description: 'User not found.' })
  async findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Req() req: Request) {
    const { data } = await this.userService.call<UserDto>({ path: `/users/${id}`, requestId: req.requestId });
    return ok(data);
  }

  /**
   * Composed from two services: the user is fetched to confirm it exists (and
   * to return a clean 404), the notifications come from the notification
   * service. The two databases are never joined.
   */
  @Get(':userId/notifications')
  @ApiOperation({ summary: 'Notifications delivered to a single user' })
  async userNotifications(
    @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string,
    @Query() query: ListNotificationsQueryDto,
    @Req() req: Request,
  ) {
    await this.userService.call<UserDto>({ path: `/users/${userId}`, requestId: req.requestId });

    const { data, pagination } = await this.notificationService.call<NotificationDto[]>({
      path: '/notifications',
      query: { page: query.page, limit: query.limit, status: query.status, userId },
      requestId: req.requestId,
    });
    return paginated(data, pagination?.page ?? query.page, pagination?.limit ?? query.limit, pagination?.total ?? data.length);
  }
}
