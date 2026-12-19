import db from "../database.js";
import { createStore } from "../node-common.js";
import { dispatchAttendanceSummaries } from "../attendance-summary-mail.js";

try {
  const result = await dispatchAttendanceSummaries(createStore(db));
  console.log(JSON.stringify(result));
} catch {
  console.error("Attendance summary worker failed. Check the private outbox status before retrying.");
  process.exitCode = 1;
} finally {
  await db.end();
}
