import { Module } from '@nestjs/common';
import { JwtModule, type JwtSignOptions } from '@nestjs/jwt';
import { CONFIG, type GatewayConfig } from '../../config/configuration';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [CONFIG],
      useFactory: (config: GatewayConfig) => ({
        secret: config.jwt.secret,
        // `expiresIn` is a config-supplied duration string ("1h", "30m"); the
        // ms typings want a literal, so the cast is unavoidable here.
        signOptions: { expiresIn: config.jwt.expiresIn, issuer: 'api-gateway' } as JwtSignOptions,
        verifyOptions: { issuer: 'api-gateway' },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService],
  exports: [JwtModule],
})
export class AuthModule {}
