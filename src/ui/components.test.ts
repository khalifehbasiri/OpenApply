import { describe, expect, it } from 'vitest';
import { filterOptions } from './components';

describe('searchable dropdowns', () => {
  const countries: [string, string][] = [['AS', 'American Samoa'], ['CA', 'Canada'], ['CF', 'Central African Republic'], ['DM', 'Dominica']];

  it('shows options containing the text, those that start with it first', () => {
    expect(filterOptions(countries, 'can').map(([v]) => v)).toEqual(['CA', 'AS', 'CF']);
    expect(filterOptions(countries, '  CANADA ').map(([v]) => v)).toEqual(['CA']);
    expect(filterOptions(countries, '')).toBe(countries);
    expect(filterOptions(countries, 'zz')).toEqual([]);
  });
});
