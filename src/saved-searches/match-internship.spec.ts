import { WorkMode } from '../internships/enums/internships.enum.js';
import { matchesFilters } from './match-internship.js';

const internship = {
  title: 'React Developer Intern',
  companyName: 'Cloudline Systems',
  skills: 'TypeScript, CSS',
  location: 'Sylhet',
  workMode: WorkMode.REMOTE,
};

describe('matchesFilters', () => {
  it.each([
    ['no filters', {}],
    ['the title', { search: 'react' }],
    ['the company', { search: ' CLOUDLINE ' }],
    ['the skills', { search: 'typescript' }],
    ['every filter', { search: 'react', location: 'sylhet', workMode: 'REMOTE' }],
    ['the order, which filters nothing', { sortBy: 'DEADLINE' }],
    ['empty values', { search: '', location: null }],
  ])('matches on %s', (_case, filters) => {
    expect(matchesFilters(internship, filters)).toBe(true);
  });

  it.each([
    ['another word', { search: 'python' }],
    ['another place', { search: 'react', location: 'Dhaka' }],
    ['another work mode', { workMode: 'ONSITE' }],
    ['a wildcard, which is plain text', { search: '%' }],
    ['a filter nobody knows', { search: 'react', salary: '10' }],
    ['a value that is no text', { search: ['react'] }],
  ])('does not match on %s', (_case, filters) => {
    expect(matchesFilters(internship, filters)).toBe(false);
  });

  it('handles an internship without location and skills', () => {
    const bare = { ...internship, location: null, skills: null };
    expect(matchesFilters(bare, { search: 'react' })).toBe(true);
    expect(matchesFilters(bare, { location: 'Sylhet' })).toBe(false);
  });
});
