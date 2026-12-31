import { Schema, model, type Types } from 'mongoose';

export interface ICategory {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  description: string;
  icon: string;
  imageUrl?: string;
  sortOrder: number;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const categorySchema = new Schema<ICategory>(
  {
    name: { type: String, required: true, trim: true, maxlength: 40 },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 50 },
    description: { type: String, default: '', maxlength: 200 },
    icon: { type: String, default: 'tag', maxlength: 40 },
    imageUrl: { type: String, maxlength: 500 },
    sortOrder: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, versionKey: false },
);

export const Category = model<ICategory>('Category', categorySchema);
