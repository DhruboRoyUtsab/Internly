import { jwtSecrets } from './jwt-secrets.js';

const long = (letter: string) => letter.repeat(32);
const production = (access?: string, refresh?: string) => () =>
  jwtSecrets({
    NODE_ENV: 'production',
    JWT_ACCESS_SECRET: access,
    JWT_REFRESH_SECRET: refresh,
  });

describe('jwtSecrets', () => {
  it('refuses to start in production with missing, short or shared secrets', () => {
    expect(production()).toThrow('JWT_ACCESS_SECRET');
    expect(production(long('a'), 'change-me')).toThrow('at least 32');
    expect(production(long('a'), long('a'))).toThrow('different');
  });

  it('accepts two long, different secrets', () => {
    expect(production(long('a'), long('b'))()).toEqual({ access: long('a'), refresh: long('b') });
  });

  it('has defaults for development', () => {
    const { access, refresh } = jwtSecrets({ NODE_ENV: 'development' });
    expect(access).not.toBe(refresh);
  });
});
