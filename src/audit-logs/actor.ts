import type { AuthenticatedUser } from '../common/interfaces/authhenticated.user.interface.js';

/** The "who" part of an audit log entry. */
export const actorOf = ({ id, email, role }: AuthenticatedUser) => ({
  actorId: id,
  actorEmail: email,
  actorRole: role,
});
