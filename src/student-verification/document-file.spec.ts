import { BadRequestException } from '@nestjs/common';
import { contentDisposition, readDocument } from './document-file.js';

const PDF = Buffer.from('%PDF-1.7 test');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const read = (originalname: string, buffer = PDF) => readDocument({ originalname, buffer });

describe('readDocument', () => {
  it.each([
    [PDF, 'application/pdf', 'id.pdf'],
    [PNG, 'image/png', 'id.png'],
    [JPG, 'image/jpeg', 'id.JPEG'],
  ])('accepts a real PDF, PNG or JPG', (buffer, mimeType, name) => {
    expect(read(name, buffer)).toEqual({
      fileName: name,
      mimeType,
      size: buffer.length,
      data: buffer,
    });
  });

  it.each([
    ['a missing file', undefined],
    ['an empty file', { originalname: 'id.pdf', buffer: Buffer.alloc(0) }],
    ['a page renamed to .pdf', { originalname: 'id.pdf', buffer: Buffer.from('<html>') }],
  ])('refuses %s', (_case, file) => {
    expect(() => readDocument(file)).toThrow(BadRequestException);
  });

  it.each([
    ['../../etc/id.pdf', 'id.pdf'],
    ['C:\\scans\\id.pdf', 'id.pdf'],
    ['id.html', 'id.html.pdf'],
    ['scan', 'scan.pdf'],
    ['.pdf', 'document.pdf'],
    ['', 'document.pdf'],
    ['a\r\nb\0.pdf', 'ab.pdf'],
    ['পরিচয়পত্র.pdf', 'পরিচয়পত্র.pdf'],
  ])('turns the name %j into %j', (given, stored) => {
    expect(read(given).fileName).toBe(stored);
  });

  it('keeps long names within the column', () => {
    const { fileName } = read(`${'a'.repeat(300)}.pdf`);
    expect(fileName).toBe(`${'a'.repeat(100)}.pdf`);
  });
});

describe('contentDisposition', () => {
  it('encodes the name', () => {
    expect(contentDisposition(`it's "id" (1).pdf`)).toBe(
      "inline; filename*=UTF-8''it%27s%20%22id%22%20%281%29.pdf",
    );
  });
});
