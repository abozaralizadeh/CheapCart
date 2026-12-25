import path from "node:path";
import { loadConfig } from "../src/lib/config";
import { refreshSample } from "../src/lib/sample";

// Sample prices carry dates, so they go stale. This runs before the app starts and once a day from
// the freshness timer. Does nothing when DATA_DIR points at real data.
const r = refreshSample(loadConfig(), path.join(process.cwd(), "data/sample"));
if (r.status === "refreshed") console.log(`Refreshed SAMPLE data (${r.prices} made-up prices).`);
if (r.status === "has-other-prices") console.warn("data/sample holds prices that are not sample prices, so nothing was refreshed. Keep real data in its own folder, such as data/live.");
