import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateStudentVerificationDto {
  @ApiPropertyOptional({
    example: '<uuid of the student user>',
    description: 'Students can omit it (defaults to themselves). Required for admins.',
  })
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiProperty({
    example: 'https://example.com/uploads/student-id.pdf',
    description: 'Reference to the submitted ID document',
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(255)
  documentUrl: string;
}
