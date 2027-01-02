import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { Users } from '../../users/entity/user.entity.js';

/**
 * One signed-in device. Access and refresh tokens carry its id (`sid`), so
 * deleting the row ends that login at once.
 */
@Entity('sessions')
export class Session {
  @PrimaryColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => Users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: Users;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  /** Id (`jti`) of the only refresh token that works. Null in sessions from before this. */
  @Column({ name: 'token_id', type: 'uuid', nullable: true })
  tokenId: string | null;

  /** The token before it, which still works for a moment after `rotatedAt`. */
  @Column({ name: 'previous_token_id', type: 'uuid', nullable: true })
  previousTokenId: string | null;

  @Column({ name: 'rotated_at', type: 'timestamptz', nullable: true })
  rotatedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
