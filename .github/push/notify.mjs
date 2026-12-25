import admin from "firebase-admin"; import webpush from "web-push"; import crypto from "node:crypto"; import fs from "node:fs";
import { message, reminder, HOUR } from "./logic.mjs";
const raw = process.env.FIREBASE_SERVICE_ACCOUNT; if (!raw) { console.log("الإشعارات ما تفعلت للحين: FIREBASE_SERVICE_ACCOUNT ناقص"); process.exit(0); }
const sa = JSON.parse(raw); admin.initializeApp({ credential: admin.credential.cert(sa) }); const db = admin.firestore(), now = Date.now();
const priv = crypto.createHash("sha256").update("tasks-vapid|" + sa.private_key).digest(), dh = crypto.createECDH("prime256v1"); dh.setPrivateKey(priv);
const pub = dh.getPublicKey().toString("base64url"); fs.writeFileSync("vapid-public.txt", pub + "\n");
webpush.setVapidDetails("https://github.com", pub, priv.toString("base64url"));
const queue = [], ob = await db.collection("outbox").limit(300).get();
for (const d of ob.docs) { const o = d.data(); if (now - o.at < 6 * HOUR) { const t = (await db.doc("tasks/" + o.task).get()).data(), m = t && message(o, t); if (m) for (const to of m.to) queue.push({ ...m, to }); } }
const st = db.doc("state/notify"), last = (await st.get()).data() || {};
if (now - (last.scan || 0) > HOUR * .9) {
  for (const d of (await db.collection("tasks").where("open", "==", true).get()).docs) { const r = reminder(d.id, d.data(), now); if (r) { queue.push(...r.msgs); await d.ref.update(r.mark); } }
  // حذف صور المهام المنتهية من 90 يوم، والسجل يبقى
  const old = await db.collection("tasks").where("purgeAt", "<=", now).limit(100).get(); let n = 0;
  for (const d of old.docs) { if (d.get("open") !== false) continue; for (const r of await d.ref.collection("photos").listDocuments()) { await r.delete(); n++; } await d.ref.update({ purgeAt: admin.firestore.FieldValue.delete() }); }
  await st.set({ scan: now }, { merge: true }); console.log("صور محذوفة:", n);
}
if (process.env.TEST === "true") queue.push({ to: "admin", title: "إشعار تجريبي", body: "الإشعارات شغالة في مهام شركة غسان القابضة", tag: "test" });
let sent = 0, failed = 0; const by = {};
for (const m of queue) {
  by[m.to] ??= (await db.collection("push_subs").where("pid", "==", m.to).get()).docs;
  for (const s of by[m.to]) try { await webpush.sendNotification({ endpoint: s.get("endpoint"), keys: s.get("keys") }, JSON.stringify(m), { TTL: 86400, urgency: "high" }); sent++; } catch (e) { failed++; console.log("سبب الفشل:", e.statusCode || e.code || e.message); if ([404, 410].includes(e.statusCode)) await s.ref.delete(); }
}
for (const d of ob.docs) await d.ref.delete();
console.log("أجهزة المدير الأساسي:", (await db.collection("push_subs").where("pid", "==", "admin").count().get()).data().count, "— كل الأجهزة:", (await db.collection("push_subs").count().get()).data().count);
console.log(`أحداث: ${ob.size}، انرسل: ${sent}، فشل: ${failed}`);
