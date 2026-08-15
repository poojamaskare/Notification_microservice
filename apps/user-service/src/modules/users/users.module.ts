import { Module } from '@nestjs/common';
import { UserEventsPublisher } from './events/user-events.publisher';
import { UsersController } from './users.controller';
import { UsersRepository } from './users.repository';
import { UsersService } from './users.service';

@Module({
  controllers: [UsersController],
  providers: [UsersService, UsersRepository, UserEventsPublisher],
  exports: [UsersService],
})
export class UsersModule {}
