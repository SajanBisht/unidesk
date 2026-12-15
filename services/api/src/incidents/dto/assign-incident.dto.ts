import { IsBoolean, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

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

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string;
}
