import type {
  ChangePasswordRequest,
  CreateUserRequest,
  LoginRequest,
  TemporaryPasswordResponse,
  UpdateUserRequest,
  UserResponse,
  UsersResponse,
} from '@mylab/shared';
import { api } from './client';

export const authApi = {
  me: () => api<UserResponse>('/auth/me'),
  login: (body: LoginRequest) => api<UserResponse>('/auth/login', { method: 'POST', body }),
  logout: () => api<void>('/auth/logout', { method: 'POST' }),
  changePassword: (body: ChangePasswordRequest) =>
    api<UserResponse>('/auth/change-password', { method: 'POST', body }),
};

export const usersApi = {
  list: () => api<UsersResponse>('/users'),
  create: (body: CreateUserRequest) =>
    api<TemporaryPasswordResponse>('/users', { method: 'POST', body }),
  update: (id: string, body: UpdateUserRequest) =>
    api<UserResponse>(`/users/${id}`, { method: 'PATCH', body }),
  resetPassword: (id: string) =>
    api<TemporaryPasswordResponse>(`/users/${id}/reset-password`, { method: 'POST' }),
  deactivate: (id: string) => api<UserResponse>(`/users/${id}/deactivate`, { method: 'POST' }),
  reactivate: (id: string) => api<UserResponse>(`/users/${id}/reactivate`, { method: 'POST' }),
  unlock: (id: string) => api<UserResponse>(`/users/${id}/unlock`, { method: 'POST' }),
};
