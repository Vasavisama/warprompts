import crypto from 'node:crypto';
import type { NotificationRecord, NotificationType } from '@trace/shared';
import type { IRepository } from '../storage/repository.js';

export interface NotificationDispatchRequest {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  relatedEntityType: NotificationRecord['relatedEntityType'];
  relatedEntityId: string;
  dedupeKey: string;
}

/**
 * Agent D: Notification Agent.
 * Dispatches privacy-safe notifications and enforces idempotency via dedupeKey.
 */
export async function dispatchNotification(
  repo: IRepository,
  req: NotificationDispatchRequest,
): Promise<{ notification: NotificationRecord; deduplicated: boolean }> {
  const existing = await repo.findNotificationByDedupeKey(req.dedupeKey);
  if (existing) {
    return { notification: existing, deduplicated: true };
  }

  const notification: NotificationRecord = {
    id: `notif_${crypto.randomUUID().slice(0, 12)}`,
    userId: req.userId,
    type: req.type,
    title: req.title,
    body: req.body,
    relatedEntityType: req.relatedEntityType,
    relatedEntityId: req.relatedEntityId,
    dedupeKey: req.dedupeKey,
    readAt: null,
    createdAt: new Date().toISOString(),
  };

  await repo.createNotification(notification);
  return { notification, deduplicated: false };
}
