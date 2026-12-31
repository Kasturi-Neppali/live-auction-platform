import type { ClientSession, Types } from 'mongoose';
import { Notification, type INotification, type NotificationType } from '../models/Notification.js';
import { bus } from './events.js';
import { presentNotification } from './presenters.js';

export interface NotificationDraft {
  user: Types.ObjectId | string;
  type: NotificationType;
  title: string;
  body: string;
  auction?: Types.ObjectId | string;
  dedupeKey?: string;
}

/**
 * Inserts notifications (optionally inside a transaction). Drafts carrying a dedupeKey that
 * already exists are skipped, which makes once-only notifications safe under re-runs.
 */
export async function createNotifications(drafts: NotificationDraft[], session?: ClientSession): Promise<INotification[]> {
  if (drafts.length === 0) return [];
  const keyed = drafts.filter((d) => d.dedupeKey).map((d) => d.dedupeKey as string);
  let toInsert = drafts;
  if (keyed.length > 0) {
    const existing = await Notification.find({ dedupeKey: { $in: keyed } }, { dedupeKey: 1 }, { session }).lean();
    const seen = new Set(existing.map((e) => e.dedupeKey));
    toInsert = drafts.filter((d) => !d.dedupeKey || !seen.has(d.dedupeKey));
  }
  if (toInsert.length === 0) return [];
  const docs = await Notification.insertMany(toInsert, { session });
  return docs.map((d) => d.toObject() as INotification);
}

/** Push already-committed notifications to connected sockets. */
export function publishNotifications(notifications: INotification[]) {
  for (const n of notifications) {
    bus.emit('notification', { userId: String(n.user), notification: presentNotification(n) });
  }
}
