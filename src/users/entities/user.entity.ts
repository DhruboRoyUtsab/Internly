// The `users` table is owned by `Users` (src/users/entity/user.entity.ts).
// A second @Entity('users') class with fewer columns made TypeORM's
// `synchronize` drop status / deleted_at / verification-token columns and
// re-add them empty on every boot. Re-export the single entity instead.
export { Users as User } from '../entity/user.entity.js';
