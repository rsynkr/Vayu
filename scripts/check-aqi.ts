/**
 * AQI correctness checks — run with `npm run check`.
 *
 * Asserts the implemented CPCB sub-index maths against hand-computed
 * breakpoint values, the category boundaries, and the "≥3 pollutants"
 * rule. Exits non-zero on any mismatch.
 */
import { computeAqi, subIndexFor, categoryForAqi, AQI_CATEGORIES } from "../shared/aqi";

let failures = 0;

function eq(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failures++;
    console.error(`  FAIL  ${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  } else {
    console.log(`  ok    ${label} = ${JSON.stringify(actual)}`);
  }
}

console.log("\nCPCB sub-index breakpoints");
eq("PM2.5 0 -> 0", subIndexFor("pm25", 0), 0);
eq("PM2.5 30 -> 50", subIndexFor("pm25", 30), 50);
eq("PM2.5 45 -> 75", subIndexFor("pm25", 45), 75);
eq("PM2.5 60 -> 100", subIndexFor("pm25", 60), 100);
eq("PM2.5 90 -> 200", subIndexFor("pm25", 90), 200);
eq("PM2.5 120 -> 300", subIndexFor("pm25", 120), 300);
eq("PM2.5 250 -> 400", subIndexFor("pm25", 250), 400);
eq("PM2.5 500 -> 500", subIndexFor("pm25", 500), 500);
eq("PM2.5 999 clamps at 500", subIndexFor("pm25", 999), 500);
eq("PM10 50 -> 50", subIndexFor("pm10", 50), 50);
eq("PM10 175 -> 150", subIndexFor("pm10", 175), 150);
eq("NO2 40 -> 50", subIndexFor("no2", 40), 50);
eq("SO2 380 -> 200", subIndexFor("so2", 380), 200);
eq("CO 1 mg/m3 -> 50", subIndexFor("co", 1), 50);
eq("CO 2 mg/m3 -> 100", subIndexFor("co", 2), 100);
eq("O3 100 -> 100", subIndexFor("o3", 100), 100);
eq("NH3 200 -> 50", subIndexFor("nh3", 200), 50);
eq("null -> null", subIndexFor("pm25", null), null);
eq("negative -> null", subIndexFor("pm25", -5), null);

console.log("\nAggregate index");
const good = computeAqi({ pm25: 20, pm10: 40, no2: 20 });
eq("all low -> 40 (PM10 dominant)", [good.aqi, good.dominantPollutant], [40, "pm10"]);
eq("category Good", good.category?.key, "good");

const severe = computeAqi({ pm25: 260, pm10: 180, no2: 60 });
eq("PM2.5 dominates at 404", [severe.aqi, severe.dominantPollutant], [404, "pm25"]);
eq("category Severe", severe.category?.key, "severe");

const insufficient = computeAqi({ pm25: 80, pm10: 120 });
eq("two pollutants -> no index", insufficient.aqi, null);
eq("flagged insufficient", insufficient.insufficient, true);
eq("but dominant is still reported", insufficient.dominantPollutant, "pm25");

const empty = computeAqi({});
eq("no concentrations -> null", empty.aqi, null);
eq("no sub-indices", empty.used.length, 0);

console.log("\nCategory boundaries");
eq("50 is Good", categoryForAqi(50).key, "good");
eq("51 is Satisfactory", categoryForAqi(51).key, "satisfactory");
eq("100 is Satisfactory", categoryForAqi(100).key, "satisfactory");
eq("101 is Moderate", categoryForAqi(101).key, "moderate");
eq("200 is Moderate", categoryForAqi(200).key, "moderate");
eq("201 is Poor", categoryForAqi(201).key, "poor");
eq("301 is Very Poor", categoryForAqi(301).key, "veryPoor");
eq("401 is Severe", categoryForAqi(401).key, "severe");
eq("500 is Severe", categoryForAqi(500).key, "severe");
eq("six categories defined", AQI_CATEGORIES.length, 6);

console.log(failures ? `\n${failures} check(s) failed\n` : "\nAll AQI checks passed\n");
process.exit(failures ? 1 : 0);
