import { Schema, model, type Types } from 'mongoose';

export const NOTIFICATION_TYPES = [
  'outbid',
  'ending_soon',
  'won',
  'lost',
  'sold',
  'unsold',
  'payment_received',
  'payment_confirmed',
  'auction_cancelled',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface INotification {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  auction?: Types.ObjectId;
  read: boolean;
  /** Present for once-only notifications so a re-run worker cannot create duplicates. */
  dedupeKey?: string;
  createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, maxlength: 140 },
    body: { type: String, required: true, maxlength: 400 },
    auction: { type: Schema.Types.ObjectId, ref: 'Auction' },
    read: { type: Boolean, default: false },
    dedupeKey: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ user: 1, read: 1 });
notificationSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });

export const Notification = model<INotification>('Notification', notificationSchema);
