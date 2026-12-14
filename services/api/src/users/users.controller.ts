import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/jwt.guard.js';
import {
  AllowEmailVerification,
  AllowForcedPasswordChange,
  CurrentUser,
  Roles,
} from '../common/auth.decorator.js';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { AuthService } from '../auth/auth.service.js';
import { CreateUserDto } from './dto/create-user.dto.js';
import { DeactivateUserDto } from './dto/deactivate-user.dto.js';
import { ListUsersDto } from './dto/list-users.dto.js';
import { UpdateInstitutionalIdDto } from './dto/update-institutional-id.dto.js';
import { UpdateUserDto } from './dto/update-user.dto.js';
import { UpdateMyProfileDto } from './dto/update-my-profile.dto.js';
import { ChangeMyEmailDto } from './dto/change-my-email.dto.js';
import { VerifyMyEmailDto } from './dto/verify-my-email.dto.js';
import { ChangePasswordDto } from '../auth/dto/change-password.dto.js';
import { UsersService } from './users.service.js';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(
    private users: UsersService,
    private auth: AuthService,
  ) {}

  @Get('me')
  getMyProfile(@CurrentUser() user: AuthenticatedUser) {
    return this.users.getMyProfile(user.sub);
  }

  @Patch('me')
  updateMyProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: UpdateMyProfileDto,
  ) {
    return this.users.updateMyProfile(user.sub, body);
  }

  @Post('me/change-email')
  changeMyEmail(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ChangeMyEmailDto,
  ) {
    return this.users.changeMyEmail(user.sub, body.email, body.currentPassword);
  }

  @Post('me/verify-email')
  @AllowEmailVerification()
  verifyMyEmail(
    @Body() body: VerifyMyEmailDto,
  ) {
    return this.users.verifyMyEmail(body.token);
  }

  @Post('me/change-password')
  @AllowForcedPasswordChange()
  changeMyPassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ChangePasswordDto,
  ) {
    if (body.newPassword !== body.confirmPassword) {
      throw new BadRequestException('Password confirmation does not match');
    }
    return this.auth.changePassword(user.sub, body.currentPassword, body.newPassword);
  }

  @Get()
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  findAll(@CurrentUser() actor: AuthenticatedUser, @Query() query: ListUsersDto) {
    return this.users.findAll(actor, query);
  }

  @Post()
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  create(@CurrentUser() actor: AuthenticatedUser, @Body() body: CreateUserDto) {
    return this.users.create(actor, body);
  }

  @Get(':id')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  findOne(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.findOne(id, actor);
  }

  @Patch(':id')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  update(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: UpdateUserDto,
  ) {
    return this.users.update(id, actor, body);
  }

  @Patch(':id/deactivate')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  deactivate(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: DeactivateUserDto,
  ) {
    return this.users.deactivate(id, actor, body.reason);
  }

  @Patch(':id/reactivate')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  reactivate(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.reactivate(id, actor);
  }

  @Post(':id/password-reset')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  async sendPasswordReset(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    await this.users.findOne(id, actor);
    return this.auth.sendPasswordResetToUser(id);
  }

  @Patch(':id/institutional-id')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  updateInstitutionalId(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: UpdateInstitutionalIdDto,
  ) {
    return this.users.update(id, actor, { institutionalId: body.institutionalId });
  }
}
