import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { InternshipSortBy, WorkMode } from '../enums/internships.enum.js';

export class PublicInternshipQueryDto {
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

  /** Matches title, company name or skills (case-insensitive). */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  /** Matches location (case-insensitive, partial). */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  location?: string;

  @IsOptional()
  @IsEnum(WorkMode, { message: 'workMode must be one of ONSITE, REMOTE, HYBRID' })
  workMode?: WorkMode;

  /** NEWEST (default) or DEADLINE (closest deadline first). */
  @IsOptional()
  @IsEnum(InternshipSortBy, { message: 'sortBy must be one of NEWEST, DEADLINE' })
  sortBy?: InternshipSortBy;
}
