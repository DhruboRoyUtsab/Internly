import { mentions, skillKey, skillsByKey } from './skill-match.js';

describe('skill matching', () => {
  it.each([
    ['Node.js', 'nodejs'],
    ['React', 'React.js'],
    ['REST APIs', 'rest-apis'],
    [' SQL ', 'sql'],
  ])('treats %s and %s as one skill', (a, b) => {
    expect(skillKey(a)).toBe(skillKey(b));
  });

  it.each([
    ['C', 'C++'],
    ['C#', 'C'],
    ['Java', 'JavaScript'],
  ])('keeps %s and %s apart', (a, b) => {
    expect(skillKey(a)).not.toBe(skillKey(b));
  });

  it('lists each skill once and ignores empty parts', () => {
    expect([...skillsByKey('React, , react.js; SQL, -').values()]).toEqual([
      'React',
      'SQL',
    ]);
    expect(skillsByKey(null).size).toBe(0);
  });

  it('finds phrases as whole words only', () => {
    expect(mentions('Web Development Intern', 'web development')).toBe(true);
    expect(mentions('Email Marketing Intern', 'AI')).toBe(false);
    expect(mentions('Email Marketing Intern', '-')).toBe(false);
  });
});
