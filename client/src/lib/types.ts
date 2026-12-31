export type AuctionStatus = 'draft' | 'scheduled' | 'live' | 'ended' | 'sold' | 'unsold' | 'cancelled';
export type Condition = 'new' | 'like_new' | 'excellent' | 'good' | 'fair';

export interface User {
  id: string;
  name: string;
  email: string;
  role: 'user' | 'admin';
  status: 'active' | 'suspended';
  city: string | null;
  createdAt: string;
}

export interface AuctionCard {
  id: string;
  title: string;
  image: string | null;
  category: { id: string; name: string; slug: string } | null;
  condition: Condition;
  seller: { id: string | null; name: string };
  currentPrice: number;
  startingPrice: number;
  bidCount: number;
  watchCount: number;
  hasReserve: boolean;
  reserveMet: boolean | null;
  leader: { id: string; alias: string } | null;
  startTime: string;
  endTime: string;
  status: AuctionStatus;
  extensionCount: number;
}

export interface AuctionDetail extends AuctionCard {
  description: string;
  images: { url: string }[];
  seller: { id: string | null; name: string; city: string | null; ratingAvg: number; ratingCount: number };
  minIncrement: number;
  minNextBid: number;
  originalEndTime: string;
  winner: { id: string; alias: string } | null;
  finalPrice: number | null;
  closedAt: string | null;
  paymentStatus: 'none' | 'pending' | 'paid';
  cancelledReason: string | null;
  version: number;
  createdAt: string;
}

export interface Bid {
  id: string;
  seq: number;
  amount: number;
  kind: 'manual' | 'auto';
  bidder: { id: string; alias: string };
  createdAt: string;
}

export interface Viewer {
  isSeller: boolean;
  isLeader: boolean;
  isWinner: boolean;
  watching: boolean;
  hasBid: boolean;
  myAutoBid: { maxAmount: number; active: boolean } | null;
  reservePrice: number | null;
}

export interface AuctionRoomData {
  auction: AuctionDetail;
  bids: Bid[];
  viewer: Viewer | null;
  serverTime: string;
}

export interface AuctionUpdateEvent {
  auctionId: string;
  currentPrice: number;
  bidCount: number;
  minNextBid: number;
  leader: { id: string; alias: string } | null;
  endTime: string;
  extensionCount: number;
  status: AuctionStatus;
  reserveMet: boolean | null;
  newBids: Bid[];
  extended: boolean;
  version: number;
  serverTime: string;
}

export interface AuctionClosedEvent {
  auctionId: string;
  status: AuctionStatus;
  winner: { id: string; alias: string } | null;
  finalPrice: number | null;
  closedAt: string;
}

export interface BidActionResult {
  auctionId: string;
  action: 'bid' | 'auto' | 'cancel_auto';
  replayed: boolean;
  isLeader: boolean;
  currentPrice: number;
  bidCount: number;
  minNextBid: number;
  endTime: string;
  extended: boolean;
  newBids: Bid[];
  myAutoBid: { maxAmount: number; active: boolean } | null;
  serverTime: string;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  icon: string;
  imageUrl: string | null;
  active: boolean;
  sortOrder: number;
  liveCount: number;
  totalCount: number;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pages: number;
}

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  auctionId: string | null;
  read: boolean;
  createdAt: string;
}

export interface PublicConfig {
  demoMode: boolean;
  demoAccounts: { role: string; email: string; password: string; label: string }[];
  paymentMode: 'razorpay' | 'demo';
  razorpayKeyId: string | null;
  uploadMode: 'cloudinary' | 'local';
  antiSnipeSeconds: number;
  maxUploadMb: number;
}

export const CONDITION_LABEL: Record<Condition, string> = {
  new: 'New',
  like_new: 'Like new',
  excellent: 'Excellent',
  good: 'Good',
  fair: 'Fair',
};
