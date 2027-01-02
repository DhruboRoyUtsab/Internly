import { IsNotEmpty, IsString } from 'class-validator';
import { Trim } from '../../common/decorators/trim.decorator.js';

export class CreateApplicationDto {
  @Trim()
  @IsNotEmpty()
  @IsString()
  coverLetterText!: string;
}
