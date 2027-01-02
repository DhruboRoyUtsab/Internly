import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Internship } from '../../internships/entities/internship.entity.js';
import { StudentProfiles } from '../../student-profile/entity/student-profile.entity.js';
import { ResumeFile } from './resume-file.entity.js';

@Entity('applications')
@Index(
  'UQ_applications_student_profile_internship',
  ['studentProfileId', 'internshipId'],
  { unique: true },
)
export class Application {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'student_profile_id', type: 'uuid' })
  studentProfileId: string;

  // For reading only. There is no foreign key, because older applications can point
  // to a deleted profile or internship; the relation is null then.
  @ManyToOne(() => StudentProfiles, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'student_profile_id' })
  studentProfile?: Relation<StudentProfiles> | null;

  @Column({ name: 'internship_id', type: 'uuid' })
  internshipId: string;

  @ManyToOne(() => Internship, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'internship_id' })
  internship?: Relation<Internship> | null;

  @Column({ name: 'cover_letter_text', type: 'text' })
  coverLetterText: string;

  @Column({
    name: 'resume_file_id',
    type: 'uuid',
    nullable: true,
  })
  resumeFileId: string | null;

  @OneToOne(() => ResumeFile, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'resume_file_id' })
  resumeFile?: Relation<ResumeFile> | null;

  @Column({
    type: 'varchar',
    length: 30,
    default: 'APPLIED',
  })
  status: string;

  @Column({
    name: 'applied_at',
    type: 'timestamptz',
    default: () => 'CURRENT_TIMESTAMP',
  })
  appliedAt: Date;

  /** When the recruiter was reminded that this one waits for a reply. */
  @Column({ name: 'reminded_at', type: 'timestamptz', nullable: true })
  remindedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}