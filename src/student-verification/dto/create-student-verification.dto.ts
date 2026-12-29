import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

export class CreateStudentVerificationDto {
  @ApiPropertyOptional({
    example: '<uuid of the student user>',
    description: 'Students can omit it (defaults to themselves). Required for admins.',
  })
  @IsOptional()
  @IsUUID()
  userId?: string;
}
