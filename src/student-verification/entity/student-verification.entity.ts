import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Users } from '../../users/entity/user.entity.js';
import type { Relation } from 'typeorm';
import { VerificationDocument } from './verification-document.entity.js';

@Entity('student_verifications')
export class StudentVerifications {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid', unique: true })
  userId: string;

  @OneToOne(() => Users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Relation<Users>;

  @Column({ type: 'varchar', length: 20, default: 'PENDING' })
  status: string;

  /** Only set on requests made before file upload existed. */
  @Column({ name: 'document_url', type: 'varchar', length: 255, nullable: true })
  documentUrl: string | null;

  @OneToOne(() => VerificationDocument, (document) => document.verification)
  document: Relation<VerificationDocument> | null;

  @Column({ name: 'admin_note', type: 'varchar', length: 255, nullable: true })
  adminNote: string | null;

  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true })
  reviewedBy: string | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deleted_at', type: 'timestamptz' })
  deleteAt: Date | null;
}
