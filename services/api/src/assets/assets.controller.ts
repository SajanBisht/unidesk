import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../common/jwt.guard.js';
import { Roles, CurrentUser } from '../common/auth.decorator.js';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { AssignAssetDto } from './dto/assign-asset.dto.js';
import { CreateAssetCategoryDto } from './dto/create-asset-category.dto.js';
import { CreateAssetDto } from './dto/create-asset.dto.js';
import { ListAssetsDto } from './dto/list-assets.dto.js';
import { UpdateAssetDto } from './dto/update-asset.dto.js';
import { UpdateAssetStatusDto } from './dto/update-asset-status.dto.js';
import { UpdateAssetCategoryDto } from './dto/update-asset-category.dto.js';
import { AssetsService } from './assets.service.js';

@Controller('assets')
@UseGuards(JwtAuthGuard)
export class AssetsController {
  constructor(private assets: AssetsService) {}

  @Get('admin/categories')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  findCategories() {
    return this.assets.findCategories();
  }

  @Post('admin/categories')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  createCategory(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: CreateAssetCategoryDto,
  ) {
    return this.assets.createCategory(actor, body);
  }

  @Patch('admin/categories/:id')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  updateCategory(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: UpdateAssetCategoryDto,
  ) {
    return this.assets.updateCategory(id, actor, body);
  }

  @Delete('admin/categories/:id')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  deleteCategory(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.assets.deleteCategory(id, actor);
  }

  @Get('admin')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  findAllForAdmin(@Query() query: ListAssetsDto) {
    return this.assets.findAllForAdmin(query);
  }

  @Post('admin')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: CreateAssetDto,
  ) {
    return this.assets.create(actor, body);
  }

  @Get('admin/:id')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  findOneForAdmin(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.assets.findOneForAdmin(id);
  }

  @Patch('admin/:id')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: UpdateAssetDto,
  ) {
    return this.assets.update(id, actor, body);
  }

  @Patch('admin/:id/status')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  updateStatus(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: UpdateAssetStatusDto,
  ) {
    return this.assets.updateStatus(id, actor, body.status);
  }

  @Post('admin/:id/assign')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  assignForAdmin(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: AssignAssetDto,
  ) {
    return this.assets.assign(id, user, body);
  }

  @Post('admin/:id/return')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  returnForAdmin(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.assets.returnAsset(id, user);
  }

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser) {
    return this.assets.findAll(user);
  }

  @Get(':id')
  findOne(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.assets.findOne(id, user);
  }

  @Post(':id/assign')
  @Roles('TECHNICIAN', 'ADMINISTRATOR', 'SUPER_ADMIN')
  assign(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: AssignAssetDto,
  ) {
    return this.assets.assign(id, user, body);
  }

  @Post(':id/return')
  @Roles('TECHNICIAN', 'ADMINISTRATOR', 'SUPER_ADMIN')
  returnAsset(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.assets.returnAsset(id, user);
  }
}
