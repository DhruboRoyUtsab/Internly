import { BadRequestException } from '@nestjs/common';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const TYPES = [
  { mimeType: 'image/jpeg', signature: [0xff, 0xd8, 0xff] },
  { mimeType: 'image/png', signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
];

/**
 * Accepts JPG and PNG. The type is read from the file's first bytes, since the name and
 * content type are whatever the sender claims.
 */
export function readProfileImage(file: { buffer: Buffer } | undefined) {
  if (!file) {
    throw new BadRequestException('Attach a photo');
  }
  const type = TYPES.find(({ signature }) => signature.every((byte, i) => file.buffer[i] === byte));
  if (!type) {
    throw new BadRequestException('The photo must be a JPG or PNG image');
  }
  return { mimeType: type.mimeType, size: file.buffer.length, data: file.buffer };
}
