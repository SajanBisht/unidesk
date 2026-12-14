import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { IncidentsService } from './incidents.service.js';
import { JwtAuthGuard } from '../common/jwt.guard.js';
import { CurrentUser, Roles } from '../common/auth.decorator.js';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { CreateIncidentDto } from './dto/create-incident.dto.js';
import { ListIncidentsDto } from './dto/list-incidents.dto.js';
import { UpdateIncidentStatusDto } from './dto/update-incident-status.dto.js';
import { AddIncidentCommentDto } from './dto/add-incident-comment.dto.js';
import { AssignIncidentDto } from './dto/assign-incident.dto.js';
import { AssignmentOptionsDto } from './dto/assignment-options.dto.js';

@Controller('incidents')
@UseGuards(JwtAuthGuard)
export class IncidentsController {
  constructor(private incidents: IncidentsService) {}

  @Get('categories')
  categories() {
    return this.incidents.categories();
  }

  @Post()
  create(@CurrentUser() user: AuthenticatedUser, @Body() body: CreateIncidentDto) { return this.incidents.create(user, body); }

  @Get()
  findAll(@CurrentUser() user: AuthenticatedUser, @Query() query: ListIncidentsDto) { return this.incidents.findAll(user, query); }

  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) { return this.incidents.findOne(id, user); }

  @Patch(':id/status')
  @Roles('TECHNICIAN','ADMINISTRATOR','SUPER_ADMIN')
  status(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() body: UpdateIncidentStatusDto) { return this.incidents.updateStatus(id, user, body); }

  @Get('assignment-options')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  assignmentOptions(@Query() query: AssignmentOptionsDto) {
    return this.incidents.assignmentOptions(query.teamId);
  }

  @Post(':id/assign')
  @Roles('TECHNICIAN','ADMINISTRATOR','SUPER_ADMIN')
  assign(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() body: AssignIncidentDto) {
    return this.incidents.assign(id, user, body);
  }

  @Post(':id/comments')
  comment(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() body: AddIncidentCommentDto) { return this.incidents.comment(id, user, body); }
}
