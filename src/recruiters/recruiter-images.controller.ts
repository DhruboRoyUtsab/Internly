import { Controller, Get, Param, ParseUUIDPipe, Res, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { RecruitersService } from './recruiters.service.js';

/** Photos need no login, so that an <img> can load them. The ids cannot be guessed. */
@ApiTags('Recruiters')
@Controller('public/recruiter-images')
export class RecruiterImagesController {
  constructor(private readonly recruitersService: RecruitersService) {}

  @ApiOperation({ summary: 'A recruiter photo' })
  @Get(':imageId')
  async getImage(
    @Param('imageId', ParseUUIDPipe) imageId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const image = await this.recruitersService.getImage(imageId);
    response.set({
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(image.data, { type: image.mimeType, length: image.size });
  }
}
