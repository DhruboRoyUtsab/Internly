import {
  IsBoolean,
  IsISO4217CurrencyCode,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { NotNull } from '../../common/decorators/not-null.decorator.js';
import { Trim } from '../../common/decorators/trim.decorator.js';

// The limits are those of the premium_plans table.
export class CreatePlanDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99_999_999.99)
  price: number;

  @NotNull()
  @IsISO4217CurrencyCode({ message: 'currency must be a currency code such as USD' })
  currency?: string;

  @NotNull()
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  billingCycle?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  stripePriceId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  stripeProductId?: string;

  @NotNull()
  @IsBoolean()
  isActive?: boolean;
}
