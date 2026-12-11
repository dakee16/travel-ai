/**
 * Starter list of group-trip destinations, until search by any place
 * (Google Places) lands. The coordinates centre the stay search.
 */
export interface DestinationOption {
  name: string;
  airport: string;
  latitude: number;
  longitude: number;
}

export const DESTINATIONS: DestinationOption[] = [
  { name: "Cancún", airport: "CUN", latitude: 21.1619, longitude: -86.8515 },
  { name: "Cabo San Lucas", airport: "SJD", latitude: 22.8905, longitude: -109.9167 },
  { name: "Puerto Vallarta", airport: "PVR", latitude: 20.6534, longitude: -105.2253 },
  { name: "Mexico City", airport: "MEX", latitude: 19.4326, longitude: -99.1332 },
  { name: "Punta Cana", airport: "PUJ", latitude: 18.5601, longitude: -68.3725 },
  { name: "San Juan", airport: "SJU", latitude: 18.4655, longitude: -66.1057 },
  { name: "Nassau", airport: "NAS", latitude: 25.0443, longitude: -77.3504 },
  { name: "Miami", airport: "MIA", latitude: 25.7617, longitude: -80.1918 },
  { name: "Orlando", airport: "MCO", latitude: 28.5384, longitude: -81.3789 },
  { name: "Nashville", airport: "BNA", latitude: 36.1627, longitude: -86.7816 },
  { name: "New Orleans", airport: "MSY", latitude: 29.9511, longitude: -90.0715 },
  { name: "Austin", airport: "AUS", latitude: 30.2672, longitude: -97.7431 },
  { name: "Las Vegas", airport: "LAS", latitude: 36.1147, longitude: -115.1728 },
  { name: "Scottsdale", airport: "PHX", latitude: 33.4942, longitude: -111.9261 },
  { name: "Denver", airport: "DEN", latitude: 39.7392, longitude: -104.9903 },
  { name: "Chicago", airport: "ORD", latitude: 41.8781, longitude: -87.6298 },
  { name: "New York City", airport: "JFK", latitude: 40.7128, longitude: -74.006 },
  { name: "Los Angeles", airport: "LAX", latitude: 34.0522, longitude: -118.2437 },
  { name: "San Diego", airport: "SAN", latitude: 32.7157, longitude: -117.1611 },
  { name: "Honolulu", airport: "HNL", latitude: 21.2793, longitude: -157.8292 },
  { name: "London", airport: "LHR", latitude: 51.5074, longitude: -0.1278 },
  { name: "Paris", airport: "CDG", latitude: 48.8566, longitude: 2.3522 },
  { name: "Barcelona", airport: "BCN", latitude: 41.3851, longitude: 2.1734 },
  { name: "Lisbon", airport: "LIS", latitude: 38.7223, longitude: -9.1393 },
  { name: "Rome", airport: "FCO", latitude: 41.9028, longitude: 12.4964 },
  { name: "Amsterdam", airport: "AMS", latitude: 52.3676, longitude: 4.9041 },
];

/** Common home airports, offered as suggestions (any 3-letter code works). */
export const HOME_AIRPORTS: { code: string; city: string }[] = [
  { code: "JFK", city: "New York JFK" },
  { code: "LGA", city: "New York LaGuardia" },
  { code: "EWR", city: "Newark" },
  { code: "BOS", city: "Boston" },
  { code: "PHL", city: "Philadelphia" },
  { code: "DCA", city: "Washington Reagan" },
  { code: "IAD", city: "Washington Dulles" },
  { code: "ATL", city: "Atlanta" },
  { code: "MIA", city: "Miami" },
  { code: "FLL", city: "Fort Lauderdale" },
  { code: "MCO", city: "Orlando" },
  { code: "CLT", city: "Charlotte" },
  { code: "ORD", city: "Chicago O'Hare" },
  { code: "MDW", city: "Chicago Midway" },
  { code: "DTW", city: "Detroit" },
  { code: "MSP", city: "Minneapolis" },
  { code: "DFW", city: "Dallas/Fort Worth" },
  { code: "IAH", city: "Houston" },
  { code: "AUS", city: "Austin" },
  { code: "DEN", city: "Denver" },
  { code: "PHX", city: "Phoenix" },
  { code: "LAS", city: "Las Vegas" },
  { code: "LAX", city: "Los Angeles" },
  { code: "SFO", city: "San Francisco" },
  { code: "SEA", city: "Seattle" },
  { code: "YYZ", city: "Toronto" },
];
