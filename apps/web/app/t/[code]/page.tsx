import type { Metadata } from "next";
import { API_URL, type PublicTrip } from "@/lib/api";
import { TripPage } from "@/components/TripPage";

interface Props {
  params: Promise<{ code: string }>;
}

/** Link previews in WhatsApp/iMessage show the trip name and who's organizing. */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  try {
    const res = await fetch(`${API_URL}/trips/${encodeURIComponent(code)}`, { cache: "no-store" });
    if (!res.ok) return { title: "Trip link · Tragent" };
    const trip = (await res.json()) as PublicTrip;
    const organizer = trip.members.find((m) => m.role === "organizer")?.name ?? "A friend";
    const title = `${trip.title} · Tragent`;
    const description = `${organizer} invited you to plan ${trip.destination.name}. Add your dates and budget in about 30 seconds. Your budget stays private.`;
    return { title, description, openGraph: { title, description, type: "website" } };
  } catch {
    return { title: "Trip link · Tragent" };
  }
}

export default async function Page({ params }: Props) {
  const { code } = await params;
  return <TripPage code={code} />;
}
