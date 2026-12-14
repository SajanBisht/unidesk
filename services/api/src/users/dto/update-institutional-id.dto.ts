import { IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateInstitutionalIdDto {
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  institutionalId!: string;
}
