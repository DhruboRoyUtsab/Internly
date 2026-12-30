import { BadRequestException } from '@nestjs/common';
import { readResume } from './resume-file.js';

const PDF = Buffer.from('%PDF-1.7 resume');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);

describe('readResume', () => {
  it('is optional', () => {
    expect(readResume(undefined)).toBeNull();
  });

  it('accepts a PDF', () => {
    expect(readResume({ originalname: 'cv.pdf', buffer: PDF })).toEqual({
      fileName: 'cv.pdf',
      mimeType: 'application/pdf',
      size: PDF.length,
      data: PDF,
    });
  });

  it.each([
    ['an image', PNG],
    ['a page', Buffer.from('<html>')],
    ['an empty file', Buffer.alloc(0)],
  ])('refuses %s named .pdf', (_case, buffer) => {
    expect(() => readResume({ originalname: 'cv.pdf', buffer })).toThrow(
      new BadRequestException('The resume must be a PDF file'),
    );
  });
});
