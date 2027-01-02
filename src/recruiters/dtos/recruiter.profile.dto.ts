import { IsOptional, IsString, IsUrl, Matches, MaxLength, MinLength } from 'class-validator';
import { Trim } from '../../common/decorators/trim.decorator.js';


export class RecruiterProfileDto {

    @IsOptional()
    @Trim()
    @IsString()
    @MaxLength(100)
    @MinLength(2)
    fullname?: string | null;

    @IsOptional()
    // At least seven digits, so spaces and brackets alone are not a number.
    @Matches(/^(?=(?:\D*\d){7})\+?[0-9\s\-()]{7,20}$/, { message: 'phone must be a valid phone number' })
    phone?:string | null

    @IsOptional()
    @IsUrl({require_protocol: true}, { message: 'imageUrl must be a valid URL' })
    @MaxLength(255)
    ImageUrl?:string | null

    @IsOptional()
    @IsString() 
    @MaxLength(1000)
    bio?: string | null;
}