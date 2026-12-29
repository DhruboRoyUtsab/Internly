import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { StudentVerifications } from './student-verification.entity.js';

/**
 * The uploaded file of a verification request. It is kept in the database
 * because hosts such as Render wipe local files on every deploy.
 */
@Entity('verification_documents')
export class VerificationDocument {
  @PrimaryColumn({ name: 'verification_id', type: 'uuid' })
  verificationId: string;

  @OneToOne(() => StudentVerifications, (verification) => verification.document, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'verification_id' })
  verification: Relation<StudentVerifications>;

  @Column({ name: 'file_name', type: 'varchar', length: 120 })
  fileName: string;

  @Column({ name: 'mime_type', type: 'varchar', length: 50 })
  mimeType: string;

  @Column({ type: 'int' })
  size: number;

  /** Loaded only by the download route. */
  @Column({ type: 'bytea', select: false })
  data: Buffer;

  @CreateDateColumn({ name: 'uploaded_at', type: 'timestamptz' })
  uploadedAt: Date;
}
