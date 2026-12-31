import { Schema, model, type Types } from 'mongoose';

export interface IAutoBid {
  _id: Types.ObjectId;
  auction: Types.ObjectId;
  user: Types.ObjectId;
  /** Secret maximum in paise. Never serialised to anyone except its owner. */
  maxAmount: number;
  /** When this maximum was committed. Earlier wins on equal maximums. */
  priorityAt: Date;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const autoBidSchema = new Schema<IAutoBid>(
  {
    auction: { type: Schema.Types.ObjectId, ref: 'Auction', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    maxAmount: { type: Number, required: true },
    priorityAt: { type: Date, required: true },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
);

autoBidSchema.index({ auction: 1, user: 1 }, { unique: true });
autoBidSchema.index({ auction: 1, active: 1 });

export const AutoBid = model<IAutoBid>('AutoBid', autoBidSchema);
