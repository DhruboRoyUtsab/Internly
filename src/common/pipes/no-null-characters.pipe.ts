import { BadRequestException, Injectable } from '@nestjs/common';
import type { ArgumentMetadata, PipeTransform } from '@nestjs/common';

function hasNullCharacter(value: unknown): boolean {
  if (typeof value === 'string') return value.includes('\0');
  if (typeof value !== 'object' || value === null) return false;
  return Object.entries(value).some(([key, part]) => key.includes('\0') || hasNullCharacter(part));
}

/** PostgreSQL cannot store the character U+0000 in a text and would fail with a 500. */
@Injectable()
export class NoNullCharactersPipe implements PipeTransform {
  transform(value: unknown, { type }: ArgumentMetadata): unknown {
    // "custom" is the signed-in user, an uploaded file and the like.
    if (type !== 'custom' && hasNullCharacter(value)) {
      throw new BadRequestException('Text must not contain null characters');
    }
    return value;
  }
}
