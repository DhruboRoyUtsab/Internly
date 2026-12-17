import { PartialType } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { CreateInternshipDto } from './create.internship.dto.js';
import { InternshipStatus } from '../enums/internships.enum.js';

export class UpdateInternshipDto extends PartialType(CreateInternshipDto) {
  /** Set to INACTIVE to stop accepting applications (hides it from the public listing). */
  @IsOptional()
  @IsEnum(InternshipStatus, { message: 'status must be one of ACTIVE, INACTIVE' })
  status?: InternshipStatus;
}
