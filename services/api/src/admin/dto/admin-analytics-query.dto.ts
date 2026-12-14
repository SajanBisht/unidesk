import { IsDateString, IsIn, IsOptional } from 'class-validator';

export class AdminAnalyticsQueryDto {
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsIn(['day', 'week', 'month'])
  grouping: 'day' | 'week' | 'month' = 'day';
}
