import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { SupportTeamsController } from './support-teams.controller.js';
import { SupportTeamsService } from './support-teams.service.js';

@Module({
  imports: [AuthModule],
  controllers: [SupportTeamsController],
  providers: [SupportTeamsService],
})
export class SupportTeamsModule {}
