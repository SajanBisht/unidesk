import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class DeactivateUserDto {
  @IsOptional()
  @IsString()
  @MinLength(4)
  @MaxLength(500)
  reason?: string;
}
