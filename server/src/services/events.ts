import { EventEmitter } from 'node:events';
import type { PublicBid } from './presenters.js';

export interface AuctionUpdateEvent {
  auctionId: string;
  currentPrice: number;
  bidCount: number;
  minNextBid: number;
  leader: { id: string; alias: string } | null;
  endTime: string;
  extensionCount: number;
  status: string;
  reserveMet: boolean | null;
  newBids: PublicBid[];
  extended: boolean;
  version: number;
  serverTime: string;
}

export interface AuctionClosedEvent {
  auctionId: string;
  status: string;
  winner: { id: string; alias: string } | null;
  finalPrice: number | null;
  closedAt: string;
  serverTime: string;
}

export interface AuctionChangedEvent {
  auctionId: string;
  reason: 'started' | 'cancelled' | 'edited' | 'paid';
}

export interface NotificationEvent {
  userId: string;
  notification: unknown;
}

interface EventMap {
  'auction:update': [AuctionUpdateEvent];
  'auction:closed': [AuctionClosedEvent];
  'auction:changed': [AuctionChangedEvent];
  notification: [NotificationEvent];
}

/** In-process bus. Services emit only AFTER their transaction commits; the socket layer listens. */
class Bus extends EventEmitter<EventMap> {}
export const bus = new Bus();
bus.setMaxListeners(50);
