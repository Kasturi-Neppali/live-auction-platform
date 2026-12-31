import { Schema, model, type Types } from 'mongoose';

export const AUCTION_STATUSES = ['draft', 'scheduled', 'live', 'ended', 'sold', 'unsold', 'cancelled'] as const;
export type AuctionStatus = (typeof AUCTION_STATUSES)[number];
export const CONDITIONS = ['new', 'like_new', 'excellent', 'good', 'fair'] as const;
export type Condition = (typeof CONDITIONS)[number];
export type PaymentStatus = 'none' | 'pending' | 'paid';

export interface IAuctionImage {
  url: string;
  publicId?: string;
}

export interface IAuction {
  _id: Types.ObjectId;
  title: string;
  description: string;
  category: Types.ObjectId;
  condition: Condition;
  images: IAuctionImage[];
  seller: Types.ObjectId;
  /** All money fields are integer paise. */
  startingPrice: number;
  minIncrement: number;
  reservePrice: number | null;
  currentPrice: number;
  startTime: Date;
  endTime: Date;
  originalEndTime: Date;
  status: AuctionStatus;
  leader: Types.ObjectId | null;
  /** When the leader committed to their current ceiling — breaks ties between equal maximums. */
  leaderPriorityAt: Date | null;
  bidCount: number;
  extensionCount: number;
  lastBidAt: Date | null;
  watchCount: number;
  /** Optimistic-concurrency counter. Every state change increments it; writers filter on it. */
  version: number;
  winner: Types.ObjectId | null;
  finalPrice: number | null;
  closedAt: Date | null;
  paymentStatus: PaymentStatus;
  endingSoonNotified: boolean;
  cancelledReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const imageSchema = new Schema<IAuctionImage>({ url: { type: String, required: true }, publicId: String }, { _id: false });

const auctionSchema = new Schema<IAuction>(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, required: true, maxlength: 5000 },
    category: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    condition: { type: String, enum: CONDITIONS, required: true },
    images: { type: [imageSchema], default: [] },
    seller: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    startingPrice: { type: Number, required: true, min: 100 },
    minIncrement: { type: Number, required: true, min: 100 },
    reservePrice: { type: Number, default: null },
    currentPrice: { type: Number, required: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    originalEndTime: { type: Date, required: true },
    status: { type: String, enum: AUCTION_STATUSES, required: true },
    leader: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    leaderPriorityAt: { type: Date, default: null },
    bidCount: { type: Number, default: 0 },
    extensionCount: { type: Number, default: 0 },
    lastBidAt: { type: Date, default: null },
    watchCount: { type: Number, default: 0 },
    version: { type: Number, default: 0 },
    winner: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    finalPrice: { type: Number, default: null },
    closedAt: { type: Date, default: null },
    paymentStatus: { type: String, enum: ['none', 'pending', 'paid'], default: 'none' },
    endingSoonNotified: { type: Boolean, default: false },
    cancelledReason: { type: String, maxlength: 300 },
  },
  { timestamps: true, versionKey: false },
);

auctionSchema.index({ status: 1, endTime: 1 });
auctionSchema.index({ status: 1, startTime: 1 });
auctionSchema.index({ category: 1, status: 1, endTime: 1 });
auctionSchema.index({ title: 'text', description: 'text' }, { weights: { title: 5, description: 1 } });

export const Auction = model<IAuction>('Auction', auctionSchema);
