export type Step = { upTo: number | null; unit: number | null; price: number | null; unknown?: boolean };
export type Pricing = { type: 'steps'; steps: Step[] } | { type: 'flat'; price: number | null; per: 'window' | 'entry' };
export type Day = number | 'H';
export type Win = { label: string; days: Day[]; from: string; to: string; cap: number | null; pricing: Pricing };
export type Special = { label: string; days: Day[]; entryFrom: string; entryTo: string; exitBy: string | null; exitNextDay: boolean; price: number | null };
export type Rules = {
  currency: string; timezone: string; freeMinutes: number; freeMode: 'within' | 'deduct' | null; windows: Win[];
  crossing: 'split' | 'carry' | null; outside: 'free' | null; dailyCap: number | null; capBasis: 'rolling_24h' | 'calendar_day' | null; specials: Special[];
};
export type Pos = { lat: number; lng: number; acc?: number };
export type Fix = Pos & { t: number; speed: number | null };
export type Lot = { id: string; name: string; address: string; rules: Rules; lat?: number; lng?: number; confirmedAt: number; updatedAt: number; version: number; disputed: boolean };
export type Session = {
  id: string; lotId: string; lotName: string; rules: Rules; entry: number;
  exit: number | null; exitFrom: number | null; auto: boolean; paid: number | null;
  holidays: Record<string, boolean>; ackOutside: boolean;
  spot: Pos | null; fixes: Fix[]; since: number; startOutside: boolean; ask: { from: number; to: number } | null;
  check?: 'reading' | 'sure' | 'check' | 'failed'; autoName?: boolean; place?: Place | null; signName?: string; photo?: string;
  read?: { text: string; unclear: string[]; report: string; choice: import('./scan').Choice | null };
};
export type Place = { name: string; address: string };
export type Car = { id: string; name: string };
export type State = { lots: Lot[]; sessions: Session[]; car: Car | null };
export type Fee = { min: number; max: number; exact: boolean; atLeast: boolean; state: string; holidayMatters: boolean; unknownFrom: number | null; items: { at: number; amount: number; label: string; capped: boolean }[]; next: { at: number; min: number; max: number } | null };
export type Draft = { name: string; address: string; text: string; unclear: string[]; rules: Rules; lotId: string | null; photo: string | null; pos: Pos | null; ackOutside: boolean; scanned: boolean; sid?: string; sure?: boolean; choice?: import('./scan').Choice | null; report?: string };
