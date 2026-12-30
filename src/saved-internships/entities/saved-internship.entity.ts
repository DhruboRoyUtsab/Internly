import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { Internship } from '../../internships/entities/internship.entity.js';

@Entity('saved_internships')
@Index(
  'UQ_saved_internships_student_internship',
  ['studentProfileId', 'internshipId'],
  { unique: true },
)
export class SavedInternship {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    name: 'student_profile_id',
    type: 'uuid',
  })
  studentProfileId!: string;

  @Column({
    name: 'internship_id',
    type: 'uuid',
  })
  internshipId!: string;

  // For reading only, and null when the internship was deleted.
  @ManyToOne(() => Internship, { createForeignKeyConstraints: false })
  @JoinColumn({ name: 'internship_id' })
  internship?: Relation<Internship> | null;

  @CreateDateColumn({
    name: 'saved_at',
    type: 'timestamptz',
  })
  savedAt!: Date;
}
