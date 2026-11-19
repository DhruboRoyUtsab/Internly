import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Users } from '../../users/entity/user.entity.js'; 

@Entity('recruiter_profile')
export class RecruiterProfileEntities {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'recruiterId', type: 'varchar' })
  recruiterId: string;


  @ManyToOne(() => Users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: Users;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone: string;

  @Column({ name: 'ImageURL', type: 'varchar', length: 255, nullable: true })
  ImageURL: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  bio: string;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string;

  
}