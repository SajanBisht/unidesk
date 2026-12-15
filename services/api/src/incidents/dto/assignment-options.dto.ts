import { IsOptional, IsUUID } from 'class-validator';

export class AssignmentOptionsDto {
  @IsOptional()
  @IsUUID()
  teamId?: string;

  @IsOptional()
  @IsUUID()
  departmentId?: string;
}
