import { IsUUID, IsNotEmpty, IsOptional, IsUrl } from 'class-validator';

/** Also accepts http://localhost:3001. The service checks that it is our own website. */
const IsWebAddress = () =>
  IsUrl({ protocols: ['http', 'https'], require_protocol: true, require_tld: false });

export class CreateCheckoutSessionDto {
  @IsUUID()
  @IsNotEmpty()
  planId: string;

  @IsWebAddress()
  @IsOptional()
  successUrl?: string;

  @IsWebAddress()
  @IsOptional()
  cancelUrl?: string;
}
