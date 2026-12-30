import { PickType } from '@nestjs/swagger';
import { PublicInternshipQueryDto } from '../../internships/dtos/public-internship-query.dto.js';

/**
 * The same filters as `GET /public/internships`, so a saved search can be opened
 * again and its alerts match what the list shows.
 */
export class SavedSearchFiltersDto extends PickType(PublicInternshipQueryDto, [
  'search',
  'location',
  'workMode',
  'sortBy',
] as const) {}
