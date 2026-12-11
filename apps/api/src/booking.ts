/**
 * Where people go to book their part once the group has picked a plan.
 * Search links with the plan's airports, dates and group size filled in,
 * so nobody re-types anything. When a provider gave a direct link for the
 * exact offer, that wins. Affiliate tags (Travelpayouts) slot in here later.
 */

export interface FlightLinkInput {
  origin: string;
  destination: string;
  depart: string;
  return: string;
}

export interface StayLinkInput {
  place: string;
  checkIn: string;
  checkOut: string;
  guests: number;
  rooms: number;
}

/** Google Flights, round trip, filled in. */
export function flightSearchUrl(f: FlightLinkInput) {
  const q = `Flights from ${f.origin} to ${f.destination} on ${f.depart} through ${f.return}`;
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(q)}`;
}

/** Hotels (Booking.com) and homes (Airbnb), filled in for the whole group. */
export function staySearchUrls(s: StayLinkInput) {
  const booking = new URL("https://www.booking.com/searchresults.html");
  booking.search = new URLSearchParams({
    ss: s.place,
    checkin: s.checkIn,
    checkout: s.checkOut,
    group_adults: String(s.guests),
    no_rooms: String(s.rooms),
    group_children: "0",
  }).toString();

  const airbnb = new URL(`https://www.airbnb.com/s/${encodeURIComponent(s.place.replace(/\s+/g, "-"))}/homes`);
  airbnb.search = new URLSearchParams({ checkin: s.checkIn, checkout: s.checkOut, adults: String(s.guests) }).toString();

  return { booking: booking.toString(), airbnb: airbnb.toString() };
}
