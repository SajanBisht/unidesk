import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class AssignAssetDto {
  @IsUUID()
  assigneeId!: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  notes?: string;
}
