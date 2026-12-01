export type Status = 'Active' | 'Closed' | 'Force Closed';
export type Trigger = 'BID_RECEIVED' | 'ANY_RANK_CHANGE' | 'L1_CHANGE';
export interface Rfq {
  id: string; referenceId: string; name: string; bidStartAt: string;
  originalCloseAt: string; currentCloseAt: string; forcedCloseAt: string;
  serviceDate: string; triggerWindowMinutes: number; extensionMinutes: number;
  triggerType: Trigger; status: Status; lowestBid: string | null; bidCount: number;
}
export interface Bid {
  id: string; supplierId: string; supplier: { carrierName: string };
  freightCharges: string; originCharges: string; destinationCharges: string;
  totalPrice: string; transitTimeDays: number; validUntil: string; submittedAt: string; rank?: number;
}
export interface Activity {
  id: string; eventType: 'BID_SUBMITTED' | 'TIME_EXTENDED'; occurredAt: string;
  reason: string; previousCloseAt: string | null; newCloseAt: string | null;
}
export interface Detail extends Rfq { serverTime: string; rankings: Bid[]; bids: Bid[]; activityLogs: Activity[] }
export const triggerLabels: Record<Trigger, string> = {
  BID_RECEIVED: 'Any bid received', ANY_RANK_CHANGE: 'Any supplier rank change', L1_CHANGE: 'Lowest bidder (L1) change',
};
