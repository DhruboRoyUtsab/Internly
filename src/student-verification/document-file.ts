import { BadRequestException } from '@nestjs/common';

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;

const TYPES = [
  { mimeType: 'application/pdf', extensions: ['pdf'], signature: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { mimeType: 'image/jpeg', extensions: ['jpg', 'jpeg'], signature: [0xff, 0xd8, 0xff] },
  {
    mimeType: 'image/png',
    extensions: ['png'],
    signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  },
];

/** The parts of a multer file used here. */
export interface UploadedDocument {
  originalname: string;
  buffer: Buffer;
}

export interface DocumentFile {
  fileName: string;
  mimeType: string;
  size: number;
  data: Buffer;
}

/**
 * Accepts PDF, JPG and PNG. The type is read from the file's first bytes,
 * since the name and content type are whatever the sender claims.
 */
export function readDocument(file: UploadedDocument | undefined): DocumentFile {
  if (!file) {
    throw new BadRequestException('Attach your student document');
  }
  const type = TYPES.find(({ signature }) => signature.every((byte, i) => file.buffer[i] === byte));
  if (!type) {
    throw new BadRequestException('The document must be a PDF, JPG or PNG file');
  }
  return {
    fileName: cleanFileName(file.originalname, type.extensions),
    mimeType: type.mimeType,
    size: file.buffer.length,
    data: file.buffer,
  };
}

/** Drops any path and control characters, and makes the extension match the real type. */
function cleanFileName(name: string, extensions: string[]): string {
  const base = name
    .split(/[\\/]/)
    .at(-1)!
    .replace(/\p{C}/gu, '')
    .trim();
  const [, stem, extension] = /^(.*)\.([^.]*)$/.exec(base) ?? [null, base, ''];
  const kept = extensions.includes(extension.toLowerCase()) ? extension : null;
  const text = Array.from(kept === null ? base : stem)
    .slice(0, 100)
    .join('');
  return `${text || 'document'}.${kept ?? extensions[0]}`;
}

/** `inline` lets the browser show the file. The name is encoded so it cannot add headers. */
export function contentDisposition(fileName: string): string {
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `inline; filename*=UTF-8''${encoded}`;
}
