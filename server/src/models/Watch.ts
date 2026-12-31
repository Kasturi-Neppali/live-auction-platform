import { Schema, model, type Types } from 'mongoose';

export interface IWatch {
  _id: Types.ObjectId;
  user: Types.ObjectId;
  auction: Types.ObjectId;
  createdAt: Date;
}

const watchSchema = new Schema<IWatch>(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    auction: { type: Schema.Types.ObjectId, ref: 'Auction', required: true, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false },
);
watchSchema.index({ user: 1, auction: 1 }, { unique: true });

export const Watch = model<IWatch>('Watch', watchSchema);
