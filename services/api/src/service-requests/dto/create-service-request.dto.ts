import { IsObject, IsOptional, IsUUID } from 'class-validator';

export class CreateServiceRequestDto {
  @IsUUID()
  itemId!: string;

  @IsOptional()
  @IsObject()
  details?: Record<string, string>;
}
