import { Schema, model, type Types } from 'mongoose';

export const REPORT_REASONS = ['counterfeit', 'prohibited_item', 'misleading', 'shill_bidding', 'other'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export type ReportStatus = 'open' | 'resolved' | 'dismissed';

export interface IReport {
  _id: Types.ObjectId;
  auction: Types.ObjectId;
  reporter: Types.ObjectId;
  reason: ReportReason;
  details: string;
  status: ReportStatus;
  resolvedBy?: Types.ObjectId;
  resolutionNote?: string;
  createdAt: Date;
  updatedAt: Date;
}

const reportSchema = new Schema<IReport>(
  {
    auction: { type: Schema.Types.ObjectId, ref: 'Auction', required: true },
    reporter: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reason: { type: String, enum: REPORT_REASONS, required: true },
    details: { type: String, default: '', maxlength: 1000 },
    status: { type: String, enum: ['open', 'resolved', 'dismissed'], default: 'open', index: true },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    resolutionNote: { type: String, maxlength: 500 },
  },
  { timestamps: true, versionKey: false },
);
reportSchema.index({ auction: 1, reporter: 1 }, { unique: true });

export const Report = model<IReport>('Report', reportSchema);
