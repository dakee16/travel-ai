/**
 * Runs the planner on the sample Cancún trip and prints the 3 plans.
 *   pnpm demo
 * Uses Duffel and Claude when DUFFEL_ACCESS_TOKEN / ANTHROPIC_API_KEY are set,
 * sample data and plain text otherwise.
 */
import { fileURLToPath } from "node:url";
import { DuffelProvider, MockProvider, TemplateWriter, createClaudeWriter, planTrip, sampleTrip } from "../src/index.js";

try {
  process.loadEnvFile(fileURLToPath(new URL("../../../.env", import.meta.url)));
} catch {
  // No .env file: run on sample data.
}

const token = process.env.DUFFEL_ACCESS_TOKEN;
const provider = token ? new DuffelProvider(token) : new MockProvider();
const writer = createClaudeWriter() ?? new TemplateWriter();
const trip = sampleTrip();

const result = await planTrip(trip, { provider, writer });

console.log(`\n${trip.title} · ${result.dates}`);
console.log(`Data: ${result.provider === "sample" ? "sample data (no Duffel key)" : "Duffel"} · Text: ${writer.name}\n`);
for (const plan of result.plans) {
  const f = plan.facts;
  const area = f.stayArea && !f.stayName.includes(f.stayArea) ? ` (${f.stayArea})` : "";
  console.log(`${f.letter} · ${f.roleText} — ${f.stayName}${area}`);
  console.log(`   ${f.perPerson} per person for flights and stay${f.perPersonRange ? ` (${f.perPersonRange} by home airport)` : ""}, ${f.allInEstimate} all in`);
  for (const fl of f.flights) {
    console.log(`   ${fl.origin} ×${fl.travelers}: departs ${fl.depart}, lands ${fl.arrive}${fl.nonstop ? ", nonstop" : ""}, ${fl.price}`);
  }
  console.log(`   Why: ${plan.why}`);
  console.log(`   Trade-off: ${plan.tradeoff}  [${plan.writtenBy}]\n`);
}
for (const w of result.warnings) console.log(`Note: ${w}`);
