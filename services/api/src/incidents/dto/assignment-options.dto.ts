import { IsUUID } from 'class-validator';

export class AssignmentOptionsDto {
  @IsUUID()
  teamId!: string;
}
