import { z } from 'zod';

/**
 * Event contracts shared by publishers and consumers.
 *
 * Rules:
 *  - Every event carries a unique `eventId` (used for consumer-side idempotency).
 *  - Every event is versioned. Breaking payload changes bump `version` and are
 *    published on a new subject suffix rather than mutating an existing shape.
 *  - Consumers validate every message against these schemas before processing.
 */

export const EVENT_SUBJECTS = {
  USER_CREATED: 'user.created',
  USER_UPDATED: 'user.updated',
  USER_DELETED: 'user.deleted',
} as const;

export type EventSubject = (typeof EVENT_SUBJECTS)[keyof typeof EVENT_SUBJECTS];

/** All events published to the EVENTS stream share this envelope. */
export const eventEnvelopeSchema = z.object({
  eventId: z.string().uuid(),
  eventType: z.string().min(1),
  version: z.number().int().positive(),
  occurredAt: z.string().datetime({ offset: true }),
  source: z.string().min(1),
  /** Propagated from the originating HTTP request for distributed tracing. */
  correlationId: z.string().min(1).optional(),
});

export const userCreatedDataSchema = z.object({
  userId: z.string().uuid(),
  name: z.string().min(1).max(120),
  email: z.string().email().max(255),
});

export const userCreatedEventSchema = eventEnvelopeSchema.extend({
  eventType: z.literal(EVENT_SUBJECTS.USER_CREATED),
  version: z.literal(1),
  source: z.literal('user-service'),
  data: userCreatedDataSchema,
});

export type EventEnvelope = z.infer<typeof eventEnvelopeSchema>;
export type UserCreatedData = z.infer<typeof userCreatedDataSchema>;
export type UserCreatedEvent = z.infer<typeof userCreatedEventSchema>;

export const USER_CREATED_VERSION = 1 as const;
