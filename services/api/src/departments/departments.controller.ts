import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles } from '../common/auth.decorator.js';
import type { AuthenticatedUser } from '../common/auth.decorator.js';
import { JwtAuthGuard } from '../common/jwt.guard.js';
import { CreateDepartmentDto } from './dto/create-department.dto.js';
import { UpdateDepartmentDto } from './dto/update-department.dto.js';
import { DepartmentsService } from './departments.service.js';

@Controller('departments')
@UseGuards(JwtAuthGuard)
@Roles('ADMINISTRATOR', 'SUPER_ADMIN')
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  findAll() {
    return this.departments.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.departments.findOne(id);
  }

  @Get(':id/role-counts')
  roleCounts(@Param('id') id: string) {
    return this.departments.roleCounts(id);
  }

  @Post()
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: CreateDepartmentDto,
  ) {
    return this.departments.create(actor, body);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @CurrentUser() actor: AuthenticatedUser,
    @Body() body: UpdateDepartmentDto,
  ) {
    return this.departments.update(id, actor, body);
  }
}
