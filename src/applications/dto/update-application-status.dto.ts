import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

import { APPLICATION_STATUSES } from '../constants/application-status.constant.js';
import { REJECTION_REASONS } from '../constants/rejection-reason.constant.js';
import type { RejectionReason } from '../constants/rejection-reason.constant.js';

export class UpdateApplicationStatusDto {
  @IsIn(APPLICATION_STATUSES)
  @IsNotEmpty()
  status!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  /** Needed to reject, and ignored for every other status. OTHER also needs a note. */
  @IsOptional()
  @IsIn(Object.keys(REJECTION_REASONS))
  reason?: RejectionReason;
}
