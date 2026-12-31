import { Schema, model, type Types } from 'mongoose';

export type BidKind = 'manual' | 'auto';

export interface IBid {
  _id: Types.ObjectId;
  auction: Types.ObjectId;
  bidder: Types.ObjectId;
  amount: number;
  kind: BidKind;
  /** 1-based position in the auction's bid history; unique per auction. */
  seq: number;
  requestKey?: string;
  createdAt: Date;
}

const bidSchema = new Schema<IBid>(
  {
    auction: { type: Schema.Types.ObjectId, ref: 'Auction', required: true },
    bidder: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    amount: { type: Number, required: true },
    kind: { type: String, enum: ['manual', 'auto'], required: true },
    seq: { type: Number, required: true },
    requestKey: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

// The unique (auction, seq) index makes a duplicated or interleaved history physically impossible.
bidSchema.index({ auction: 1, seq: 1 }, { unique: true });
bidSchema.index({ bidder: 1, createdAt: -1 });
bidSchema.index({ createdAt: 1 });

export const Bid = model<IBid>('Bid', bidSchema);
