import { Schema, model, type Types } from 'mongoose';

/** Idempotency record: one per (user, key). Written in the same transaction as the bid it represents. */
export interface IBidRequest {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  key: string;
  auction: Types.ObjectId;
  fingerprint: string;
  result: unknown;
  createdAt: Date;
}

const bidRequestSchema = new Schema<IBidRequest>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    key: { type: String, required: true },
    auction: { type: Schema.Types.ObjectId, ref: 'Auction', required: true },
    fingerprint: { type: String, required: true },
    result: { type: Schema.Types.Mixed, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

bidRequestSchema.index({ user: 1, key: 1 }, { unique: true });
bidRequestSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 7 });

export const BidRequest = model<IBidRequest>('BidRequest', bidRequestSchema);
