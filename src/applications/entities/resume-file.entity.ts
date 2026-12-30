import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { StudentProfiles } from '../../student-profile/entity/student-profile.entity.js';

/**
 * The resume sent with an application. It is kept in the database, because hosts
 * wipe local files. `data` is only read when somebody opens the file.
 */
@Entity('resume_files')
export class ResumeFile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'student_profile_id', type: 'uuid' })
  studentProfileId: string;

  // Erasing a student erases their resumes too.
  @ManyToOne(() => StudentProfiles, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'student_profile_id' })
  studentProfile: Relation<StudentProfiles>;

  @Column({ name: 'file_name', type: 'varchar', length: 120 })
  fileName: string;

  @Column({ name: 'mime_type', type: 'varchar', length: 50 })
  mimeType: string;

  @Column({ type: 'int' })
  size: number;

  @Column({ type: 'bytea', select: false })
  data: Buffer;

  @CreateDateColumn({ name: 'uploaded_at', type: 'timestamptz' })
  uploadedAt: Date;
}
