import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

export class DecideApprovalDto {
  @IsBoolean()
  approved!: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comments?: string;
}
