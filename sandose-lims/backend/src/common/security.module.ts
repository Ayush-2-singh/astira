import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';

/**
 * A missing JWT_SECRET used to fall back to a publicly known string, which means
 * any deployment that forgot the env var signed admin tokens with a value in this
 * repository. Fail at boot instead: a container that cannot start is a deploy that
 * gets noticed, unlike one that quietly issues forgeable tokens.
 */
export const jwtSecret = (): string => {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      'JWT_SECRET must be set to at least 32 random characters (openssl rand -base64 48). ' +
        'Refusing to start with a default secret.',
    );
  }
  return secret;
};

/**
 * Global JWT module so every feature module's guards can inject JwtService
 * without re-registering the module.
 */
@Global()
@Module({
  imports: [
    JwtModule.register({
      secret: jwtSecret(),
      signOptions: { expiresIn: '8h' },
    }),
  ],
  exports: [JwtModule],
})
export class SecurityModule {}
