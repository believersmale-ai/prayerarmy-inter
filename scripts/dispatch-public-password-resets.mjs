import db from "../database.js";
import { createStore } from "../node-common.js";
import { dispatchPasswordResetMail, passwordResetPreflight } from "../public-password-reset.js";

try {
  const store=createStore(db);
  if(process.argv.includes("--check")) {
    const result=await passwordResetPreflight(store);
    console.log(JSON.stringify(result));
    if(!result.configured || !result.migrationReady) process.exitCode=1;
  } else {
    console.log(JSON.stringify(await dispatchPasswordResetMail(store)));
  }
}
catch { console.error("Public password-reset dispatch failed"); process.exitCode=1; }
finally { await db.end(); }
