import db from "../database.js";
import { createStore } from "../node-common.js";
import { dispatchPasswordResetMail } from "../public-password-reset.js";

try { console.log(JSON.stringify(await dispatchPasswordResetMail(createStore(db)))); }
catch { console.error("Public password-reset dispatch failed"); process.exitCode=1; }
finally { await db.end(); }
