import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { RecruiterProfileEntities } from './recruiter.profile.entities.js';

/**
 * A recruiter's uploaded photo. It is kept in the database, because hosts wipe local
 * files. A new upload gets a new row and id, so browsers can cache each one for good.
 */
@Entity('recruiter_images')
export class RecruiterImage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'recruiter_profile_id', type: 'uuid' })
  recruiterProfileId: string;

  @OneToOne(() => RecruiterProfileEntities, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'recruiter_profile_id' })
  recruiterProfile: Relation<RecruiterProfileEntities>;

  @Column({ name: 'mime_type', type: 'varchar', length: 50 })
  mimeType: string;

  @Column({ type: 'int' })
  size: number;

  @Column({ type: 'bytea', select: false })
  data: Buffer;

  @CreateDateColumn({ name: 'uploaded_at', type: 'timestamptz' })
  uploadedAt: Date;
}
