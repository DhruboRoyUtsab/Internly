import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import {
  InternshipSortBy,
  InternshipStatus,
  InternshipVisibility,
  WorkMode,
} from '../enums/internships.enum.js';

/** Filters for the recruiter's own list and the admin's list of every internship. */
export class InternshipListQueryDto {
  /** Page number, starting at 1. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page?: number;

  /** Items per page (max 50). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;

  /** Matches title or company name (case-insensitive). */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsEnum(InternshipStatus, { message: 'status must be one of ACTIVE, INACTIVE' })
  status?: InternshipStatus;

  @IsOptional()
  @IsEnum(WorkMode, { message: 'workMode must be one of ONSITE, REMOTE, HYBRID' })
  workMode?: WorkMode;

  @IsOptional()
  @IsEnum(InternshipVisibility, {
    message: 'visibility must be one of STANDARD, PREMIUM_EXCLUSIVE',
  })
  visibility?: InternshipVisibility;

  /** NEWEST (default) or DEADLINE (closest deadline first). */
  @IsOptional()
  @IsEnum(InternshipSortBy, { message: 'sortBy must be one of NEWEST, DEADLINE' })
  sortBy?: InternshipSortBy;
}
