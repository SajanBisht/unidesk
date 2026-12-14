import { IsString, MinLength } from 'class-validator';

export class AddTeamMemberDto {
  @IsString()
  @MinLength(1)
  userId!: string;
}
