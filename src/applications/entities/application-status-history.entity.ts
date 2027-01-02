import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';

import { Application } from './application.entity.js';
import type { RejectionReason } from '../constants/rejection-reason.constant.js';

@Entity('application_status_history')
export class ApplicationStatusHistory{
    @PrimaryGeneratedColumn('uuid')
    id!: string;

    @ManyToOne(()=> Application,{
        onDelete: 'CASCADE',
    })
    @JoinColumn({name: 'application_id'})
    application!: Application;

    // Was a @RelationId, which is read-only: the link was never saved and every
    // query by it failed. Nullable, because rows from that time have no link.
    @Column({ name: 'application_id', type: 'uuid', nullable: true })
    applicationId: string;

    @Column({
        name: 'from_status',
        type: 'varchar',
        length: 30,
        nullable: true,
    })
    fromStatus!: string|null;

    @Column({
        name: 'to_status',
        type: 'varchar',
        length: 30,
    })
    toStatus!: string;

    @Column({
        type: 'text',
        nullable: true,
    })
    note!: string|null;

    /** Only for a rejection. Null for those from before reasons were asked. */
    @Column({
        type: 'varchar',
        length: 30,
        nullable: true,
    })
    reason!: RejectionReason|null;

    @CreateDateColumn({
        name: 'created_at',
        type: 'timestamptz',
    })
    createdAt!: Date;
}
