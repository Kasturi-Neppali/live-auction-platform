import { Schema, model, type Types } from 'mongoose';

export interface IRating {
  _id: Types.ObjectId;
  auction: Types.ObjectId;
  seller: Types.ObjectId;
  buyer: Types.ObjectId;
  score: number;
  comment: string;
  createdAt: Date;
}

const ratingSchema = new Schema<IRating>(
  {
    auction: { type: Schema.Types.ObjectId, ref: 'Auction', required: true, unique: true },
    seller: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    buyer: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    score: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: '', maxlength: 600 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);

export const Rating = model<IRating>('Rating', ratingSchema);
