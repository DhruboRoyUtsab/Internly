/** The fields a PATCH body really holds. The others are undefined and must not overwrite. */
export function sentFields<T extends object>(dto: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(dto).filter(([, value]) => value !== undefined && value !== null),
  ) as Partial<T>;
}
