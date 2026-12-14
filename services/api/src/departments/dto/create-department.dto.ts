import { IsEnum, IsString, MaxLength, MinLength } from 'class-validator';
import { DepartmentType } from '@prisma/client';

export class CreateDepartmentDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(20)
  code!: string;

  @IsEnum(DepartmentType)
  type!: DepartmentType;
}
