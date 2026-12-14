import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles } from '../common/auth.decorator.js';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { JwtAuthGuard } from '../common/jwt.guard.js';
import { AddTeamMemberDto } from './dto/add-team-member.dto.js';
import { CreateSupportTeamDto } from './dto/create-support-team.dto.js';
import { UpdateSupportTeamDto } from './dto/update-support-team.dto.js';
import { SupportTeamsService } from './support-teams.service.js';

@Controller('support-teams')
@UseGuards(JwtAuthGuard)
@Roles('ADMINISTRATOR', 'SUPER_ADMIN')
export class SupportTeamsController {
  constructor(private readonly supportTeams: SupportTeamsService) {}

  @Get()
  findAll() {
    return this.supportTeams.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.supportTeams.findOne(id);
  }

  @Post()
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: CreateSupportTeamDto,
  ) {
    return this.supportTeams.create(actor, body);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: UpdateSupportTeamDto,
  ) {
    return this.supportTeams.update(id, actor, body);
  }

  @Post(':id/members')
  addMember(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: AddTeamMemberDto,
  ) {
    return this.supportTeams.addMember(id, actor, body);
  }

  @Delete(':id/members/:userId')
  removeMember(
    @Param('id') id: string,
    @Param('userId') userId: string,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.supportTeams.removeMember(id, userId, actor);
  }
}
