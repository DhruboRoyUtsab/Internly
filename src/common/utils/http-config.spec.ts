import { describe, expect, it } from 'vitest';
import { allowedOrigins, trustedProxy } from './http-config.js';

describe('allowedOrigins', () => {
  it('splits, trims and drops trailing slashes', () => {
    expect(allowedOrigins('https://a.test/, http://localhost:3001 ,')).toEqual([
      'https://a.test',
      'http://localhost:3001',
    ]);
  });

  it('falls back to the local frontend, never to every origin', () => {
    expect(allowedOrigins(undefined)).toEqual(['http://localhost:3001']);
    expect(allowedOrigins(' , ')).toEqual(['http://localhost:3001']);
  });
});

describe('trustedProxy', () => {
  it('reads hops as a number and addresses as text', () => {
    expect(trustedProxy('1')).toBe(1);
    expect(trustedProxy('10.0.0.0/8')).toBe('10.0.0.0/8');
    expect(trustedProxy('')).toBe('loopback');
  });
});
