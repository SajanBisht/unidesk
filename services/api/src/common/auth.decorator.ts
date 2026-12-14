import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { Role } from '@prisma/client';

export const ROLES_KEY = 'roles';
export const ALLOW_FORCED_PASSWORD_CHANGE_KEY = 'allowForcedPasswordChange';
export const ALLOW_EMAIL_VERIFICATION_KEY = 'allowEmailVerification';
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);
export const AllowForcedPasswordChange = () =>
  SetMetadata(ALLOW_FORCED_PASSWORD_CHANGE_KEY, true);
export const AllowEmailVerification = () =>
  SetMetadata(ALLOW_EMAIL_VERIFICATION_KEY, true);
export interface AuthenticatedUser {
  sub: string;
  email: string;
  role: Role;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser | undefined =>
    ctx.switchToHttp().getRequest<{ user?: AuthenticatedUser }>().user,
);
