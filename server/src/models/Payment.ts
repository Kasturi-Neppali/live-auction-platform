import { Schema, model, type Types } from 'mongoose';

export type PaymentProvider = 'razorpay' | 'demo';
export type PaymentRecordStatus = 'created' | 'paid' | 'failed';

export interface IPayment {
  _id: Types.ObjectId;
  auction: Types.ObjectId;
  buyer: Types.ObjectId;
  seller: Types.ObjectId;
  amount: number;
  currency: 'INR';
  provider: PaymentProvider;
  status: PaymentRecordStatus;
  orderId?: string;
  paymentId?: string;
  signature?: string;
  paidAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    auction: { type: Schema.Types.ObjectId, ref: 'Auction', required: true, unique: true },
    buyer: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    seller: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    amount: { type: Number, required: true },
    currency: { type: String, enum: ['INR'], default: 'INR' },
    provider: { type: String, enum: ['razorpay', 'demo'], required: true },
    status: { type: String, enum: ['created', 'paid', 'failed'], default: 'created' },
    orderId: { type: String, index: true, sparse: true },
    paymentId: { type: String },
    signature: { type: String },
    paidAt: { type: Date },
  },
  { timestamps: true, versionKey: false },
);

export const Payment = model<IPayment>('Payment', paymentSchema);
