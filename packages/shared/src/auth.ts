import { z } from 'zod';

export const ROLES = ['admin', 'user'] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 32;
export const PASSWORD_MIN_LENGTH = 12;
// Upper bound protects the server from hashing arbitrarily large inputs.
export const PASSWORD_MAX_LENGTH = 128;

/** Usernames are case-insensitive and stored lowercased. */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(USERNAME_MIN_LENGTH)
  .max(USERNAME_MAX_LENGTH)
  .regex(
    /^[a-z0-9][a-z0-9._-]*$/,
    'Use letters, digits, ".", "_" or "-" (must start with a letter or digit)',
  );

export const displayNameSchema = z.string().trim().min(1).max(100);

export const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

// Login does not enforce the password policy; it only bounds input size.
export const loginRequestSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(USERNAME_MAX_LENGTH),
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const changePasswordRequestSchema = z
  .object({
    currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: 'New password must differ from the current password',
    path: ['newPassword'],
  });
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  /** Set while the account is locked out after failed logins. */
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface UserResponse {
  user: PublicUser;
}

export interface UsersResponse {
  users: PublicUser[];
}

// Admin user management. Passwords are never chosen by the admin: the server generates a
// one-time temporary password and the user must change it on first login.
export const createUserRequestSchema = z.object({
  username: usernameSchema,
  displayName: displayNameSchema,
  role: roleSchema.default('user'),
});
export type CreateUserRequest = z.input<typeof createUserRequestSchema>;

export const updateUserRequestSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    role: roleSchema.optional(),
  })
  .refine((v) => v.displayName !== undefined || v.role !== undefined, {
    message: 'Nothing to update',
  });
export type UpdateUserRequest = z.infer<typeof updateUserRequestSchema>;

export interface TemporaryPasswordResponse {
  user: PublicUser;
  /** Shown once; never stored in plain text. */
  temporaryPassword: string;
}
