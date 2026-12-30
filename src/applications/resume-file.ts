import { BadRequestException } from '@nestjs/common';
import { readDocument } from '../student-verification/document-file.js';
import type {
  DocumentFile,
  UploadedDocument,
} from '../student-verification/document-file.js';

const PDF_SIGNATURE = Buffer.from('%PDF-');

/** A resume is optional, and must be a real PDF whatever its name says. */
export function readResume(file: UploadedDocument | undefined): DocumentFile | null {
  if (!file) {
    return null;
  }
  if (!file.buffer.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE)) {
    throw new BadRequestException('The resume must be a PDF file');
  }
  return readDocument(file);
}
