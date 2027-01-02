import { PartialType } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { NotNull } from '../../common/decorators/not-null.decorator.js';
import { CreateInternshipDto } from './create.internship.dto.js';
import { InternshipStatus } from '../enums/internships.enum.js';

// Any field can be left out, but null only clears the optional ones.
export class UpdateInternshipDto extends PartialType(CreateInternshipDto, {
  skipNullProperties: false,
}) {
  /** Set to INACTIVE to stop accepting applications (hides it from the public listing). */
  @NotNull()
  @IsEnum(InternshipStatus, { message: 'status must be one of ACTIVE, INACTIVE' })
  status?: InternshipStatus;
}
