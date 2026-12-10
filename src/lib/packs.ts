export interface CreditPack {
  id: string;
  name: string;
  credits: number;
  priceKes: number;
  badge?: string;
}

export const CREDIT_PACKS: CreditPack[] = [
  {
    id: "starter",
    name: "Starter Pack",
    credits: 5,
    priceKes: 250,
  },
  {
    id: "creator",
    name: "Creator Pack",
    credits: 15,
    priceKes: 600,
    badge: "Best Value",
  },
  {
    id: "studio",
    name: "Studio Pack",
    credits: 40,
    priceKes: 1400,
  },
];