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
import { RespondAssignmentDto } from './dto/respond-assignment.dto.js';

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

  @Get('assigned')
  @Roles('TECHNICIAN', 'FACULTY')
  findAssigned(@CurrentUser() user: AuthenticatedUser, @Query() query: ListIncidentsDto) {
    return this.incidents.findAll(user, query, true);
  }

  @Post(':id/assignment/accept')
  @Roles('TECHNICIAN', 'FACULTY')
  acceptAssignment(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.incidents.respondToAssignment(id, user, true);
  }

  @Post(':id/assignment/reject')
  @Roles('TECHNICIAN', 'FACULTY')
  rejectAssignment(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() body: RespondAssignmentDto) {
    return this.incidents.respondToAssignment(id, user, false, body.reason);
  }

  @Get('assignment-options')
  @Roles('ADMINISTRATOR', 'SUPER_ADMIN')
  assignmentOptions(@Query() query: AssignmentOptionsDto) {
    return this.incidents.assignmentOptions(query.teamId, query.departmentId);
  }

  @Get(':id')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) { return this.incidents.findOne(id, user); }

  @Patch(':id/status')
  @Roles('TECHNICIAN', 'FACULTY', 'ADMINISTRATOR', 'SUPER_ADMIN')
  status(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() body: UpdateIncidentStatusDto) { return this.incidents.updateStatus(id, user, body); }

  @Post(':id/assign')
  @Roles('ADMINISTRATOR','SUPER_ADMIN')
  assign(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() body: AssignIncidentDto) {
    return this.incidents.assign(id, user, body);
  }

  @Post(':id/unassign')
  @Roles('ADMINISTRATOR','SUPER_ADMIN')
  unassign(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() body: AssignIncidentDto) {
    return this.incidents.assign(id, user, { clearTeam: true, assigneeId: null, reason: body.reason });
  }

  @Get(':id/assignment-history')
  assignmentHistory(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser) {
    return this.incidents.assignmentHistory(id, user);
  }

  @Post(':id/comments')
  comment(@Param('id') id: string, @CurrentUser() user: AuthenticatedUser, @Body() body: AddIncidentCommentDto) { return this.incidents.comment(id, user, body); }
}
