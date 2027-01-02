import { ValidateIf } from 'class-validator';

/** Like `@IsOptional()`, but only for a missing field: null is checked, and so refused. */
export const NotNull = () => ValidateIf((_object, value) => value !== undefined);
