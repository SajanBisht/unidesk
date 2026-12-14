import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../common/jwt.guard.js';
import { Roles, CurrentUser } from '../common/auth.decorator.js';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { AssignAssetDto } from './dto/assign-asset.dto.js';
import { AssetsService } from './assets.service.js';

@Controller('assets')
@UseGuards(JwtAuthGuard)
export class AssetsController {
  constructor(private assets: AssetsService) {}
  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.assets.findAll(user);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.assets.findOne(id, user);
  }

  @Post(':id/assign')
  @Roles('TECHNICIAN', 'ADMINISTRATOR', 'SUPER_ADMIN')
  assign(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: AssignAssetDto,
  ) {
    return this.assets.assign(id, user, body);
  }

  @Post(':id/return')
  @Roles('TECHNICIAN', 'ADMINISTRATOR', 'SUPER_ADMIN')
  returnAsset(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.assets.returnAsset(id, user);
  }
}
