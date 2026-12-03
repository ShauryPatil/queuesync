export type RestaurantTableCandidate = {
  resourceId: string;
  slotId: string;
  tableCapacity: number;
  slotCapacity: number;
  activeReservations: number;
  section: string | null;
  active: boolean;
};

/** Chooses a real table after the caller has locked its resource rows in stable order. */
export function selectRestaurantTable(
  candidates: RestaurantTableCandidate[],
  partySize: number,
  diningSection?: string,
  preferredResourceId?: string,
) {
  return candidates.find(candidate =>
    candidate.active &&
    candidate.tableCapacity >= partySize &&
    candidate.activeReservations < candidate.slotCapacity &&
    (!diningSection || candidate.section === diningSection) &&
    (!preferredResourceId || candidate.resourceId === preferredResourceId)
  );
}
