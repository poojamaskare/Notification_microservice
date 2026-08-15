/** Shapes exchanged over REST between the frontend, gateway and services. */

export type UserStatus = 'ACTIVE' | 'INACTIVE';

export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  createdAt: string;
  updatedAt: string;
}

export type UserRole = 'ADMIN' | 'USER';

export type NotificationStatus = 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED';
export type NotificationType = 'WELCOME';

export interface NotificationAttemptDto {
  attemptNumber: number;
  status: 'SUCCESS' | 'FAILED';
  error: string | null;
  durationMs: number | null;
  createdAt: string;
}

export interface NotificationDto {
  id: string;
  eventId: string;
  userId: string;
  recipient: string;
  type: NotificationType;
  status: NotificationStatus;
  attemptCount: number;
  lastError: string | null;
  lastAttemptAt: string | null;
  createdAt: string;
  updatedAt: string;
  attempts?: NotificationAttemptDto[];
}

export interface NotificationMetrics {
  total: number;
  pending: number;
  processing: number;
  sent: number;
  failed: number;
  messagesProcessed: number;
  messagesRetried: number;
  averageProcessingMs: number | null;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccess<T> {
  success: true;
  data: T;
  pagination?: Pagination;
  requestId?: string;
}

export interface ApiError {
  success: false;
  error: { code: string; message: string; details?: unknown };
  requestId: string;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export type ComponentStatus = 'ONLINE' | 'DEGRADED' | 'OFFLINE';

export interface ComponentHealth {
  name: string;
  kind: 'service' | 'database' | 'broker';
  status: ComponentStatus;
  latencyMs: number | null;
  lastCheckedAt: string;
  details?: Record<string, string | number | boolean | null>;
  error?: string;
}

export interface ActivityItem {
  id: string;
  type: 'USER_CREATED' | 'NOTIFICATION_SENT' | 'NOTIFICATION_RETRY' | 'NOTIFICATION_FAILED';
  message: string;
  occurredAt: string;
}
