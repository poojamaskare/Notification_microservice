'use client';

import { useMutation, useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import type {
  ActivityItem,
  ComponentHealth,
  NotificationDto,
  NotificationMetrics,
  NotificationStatus,
  Pagination,
  UserDto,
} from '@platform/contracts';
import { apiRequest, type ApiResult } from '@/lib/api';

/**
 * Polling intervals.
 *
 * The platform is asynchronous by design: a notification moves
 * PENDING → PROCESSING → SENT seconds after the user is created, with no push
 * channel to the browser. Polling with React Query is the deliberate choice —
 * adding a WebSocket here would be the first step towards weakening the
 * event-driven boundary the architecture exists to demonstrate.
 */
export const POLL_INTERVAL = {
  dashboard: 5_000,
  notifications: 4_000,
  system: 10_000,
} as const;

export const queryKeys = {
  overview: ['overview'] as const,
  users: (params: UsersParams) => ['users', params] as const,
  user: (id: string) => ['user', id] as const,
  notifications: (params: NotificationsParams) => ['notifications', params] as const,
  notification: (id: string) => ['notification', id] as const,
  userNotifications: (userId: string) => ['user-notifications', userId] as const,
  system: ['system-components'] as const,
};

export interface UsersParams {
  page: number;
  limit: number;
  search?: string;
}

export interface NotificationsParams {
  page: number;
  limit: number;
  status?: NotificationStatus;
  search?: string;
}

export interface DashboardOverview {
  users: { total: number };
  notifications: NotificationMetrics;
  activity: ActivityItem[];
}

export function useOverview() {
  return useQuery({
    queryKey: queryKeys.overview,
    queryFn: () => apiRequest<DashboardOverview>('/system/overview').then((r) => r.data),
    refetchInterval: POLL_INTERVAL.dashboard,
  });
}

export function useUsers(params: UsersParams) {
  return useQuery({
    queryKey: queryKeys.users(params),
    queryFn: () => apiRequest<UserDto[]>('/users', { query: { ...params } }),
    // Keeps the previous page visible while the next one loads, instead of
    // collapsing the table to a skeleton on every page change.
    placeholderData: (previous) => previous,
  });
}

export function useUser(id: string, options?: Partial<UseQueryOptions<UserDto>>) {
  return useQuery({
    queryKey: queryKeys.user(id),
    queryFn: () => apiRequest<UserDto>(`/users/${id}`).then((r) => r.data),
    ...options,
  });
}

export function useUserNotifications(userId: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.userNotifications(userId),
    queryFn: () => apiRequest<NotificationDto[]>(`/users/${userId}/notifications`, { query: { limit: 20 } }).then((r) => r.data),
    enabled,
    refetchInterval: POLL_INTERVAL.notifications,
  });
}

export function useNotifications(params: NotificationsParams) {
  return useQuery({
    queryKey: queryKeys.notifications(params),
    queryFn: () => apiRequest<NotificationDto[]>('/notifications', { query: { ...params } }),
    placeholderData: (previous) => previous,
    refetchInterval: POLL_INTERVAL.notifications,
  });
}

export function useNotification(id: string | null) {
  return useQuery({
    queryKey: queryKeys.notification(id ?? ''),
    queryFn: () => apiRequest<NotificationDto>(`/notifications/${id}`).then((r) => r.data),
    enabled: !!id,
    // A notification that is still in flight is re-fetched until it settles.
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'SENT' || status === 'FAILED' ? false : POLL_INTERVAL.notifications;
    },
  });
}

export function useSystemComponents() {
  return useQuery({
    queryKey: queryKeys.system,
    queryFn: () => apiRequest<ComponentHealth[]>('/system/services').then((r) => r.data),
    refetchInterval: POLL_INTERVAL.system,
  });
}

export interface CreateUserInput {
  name: string;
  email: string;
  password: string;
}

export function useCreateUser() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateUserInput) => apiRequest<UserDto>('/users', { method: 'POST', body: input }).then((r) => r.data),
    onSuccess: () => {
      // The user exists now; the notification it triggers will appear on the
      // next poll, which is exactly the asynchrony we want to be visible.
      queryClient.invalidateQueries({ queryKey: ['users'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.overview });
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export type { ApiResult, Pagination };
