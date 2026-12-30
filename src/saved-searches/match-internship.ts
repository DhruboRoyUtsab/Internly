import type { Internship } from '../internships/entities/internship.entity.js';

const KNOWN_FILTERS = ['search', 'location', 'workMode', 'sortBy'];

function contains(text: string | null, part: string): boolean {
  return (text ?? '').toLowerCase().includes(part.toLowerCase());
}

/** Whether `GET /public/internships` would list this internship for these filters. */
export function matchesFilters(
  internship: Pick<
    Internship,
    'title' | 'companyName' | 'skills' | 'location' | 'workMode'
  >,
  filters: Record<string, unknown>,
): boolean {
  // Searches saved before filters were checked can hold anything. Ignoring a filter
  // would send alerts the student did not ask for.
  const used = Object.entries(filters).filter(([, value]) => value != null && value !== '');
  if (used.some(([key, value]) => !KNOWN_FILTERS.includes(key) || typeof value !== 'string')) {
    return false;
  }

  const { search = '', location = '', workMode } = Object.fromEntries(used) as Record<
    string,
    string | undefined
  >;
  const { title, companyName, skills } = internship;
  return (
    [title, companyName, skills].some((text) => contains(text, search.trim())) &&
    contains(internship.location, location.trim()) &&
    (!workMode || internship.workMode === (workMode as Internship['workMode']))
  );
}
