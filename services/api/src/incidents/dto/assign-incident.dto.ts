import { IsBoolean, IsOptional, IsUUID } from 'class-validator';

export class AssignIncidentDto {
  @IsOptional()
  @IsUUID()
  assigneeId?: string;

  @IsOptional()
  @IsUUID()
  teamId?: string | null;

  @IsOptional()
  @IsBoolean()
  clearTeam?: boolean;
}
