import admin from "firebase-admin"; import webpush from "web-push"; import crypto from "node:crypto"; import fs from "node:fs";
import { message, reminder, isMate, endMate, HOUR } from "./logic.mjs"; import { tenants, tellTenants } from "./tenants.mjs";
const raw = process.env.FIREBASE_SERVICE_ACCOUNT; if (!raw) { console.log("الإشعارات ما تفعلت للحين: FIREBASE_SERVICE_ACCOUNT ناقص"); process.exit(0); }
const sa = JSON.parse(raw); admin.initializeApp({ credential: admin.credential.cert(sa) }); const db = admin.firestore();
const priv = crypto.createHash("sha256").update("tasks-vapid|" + sa.private_key).digest(), dh = crypto.createECDH("prime256v1"); dh.setPrivateKey(priv);
const pub = dh.getPublicKey().toString("base64url"); fs.writeFileSync("vapid-public.txt", pub + "\n");
webpush.setVapidDetails("https://github.com", pub, priv.toString("base64url"));
// طلبات المستأجرين تحتاج مفتاح إدارة الأملاك. لو ناقص أو تعطل، إشعارات المهام ما تتأثر
let AM = null; try { const k = JSON.parse(process.env.AMLAK_SERVICE_ACCOUNT || "null"); if (k?.project_id === "amlak-f4261") AM = admin.initializeApp({ credential: admin.credential.cert(k) }, "amlak").firestore(); else console.log("طلبات المستأجرين متوقفة: AMLAK_SERVICE_ACCOUNT ناقص"); } catch { console.log("AMLAK_SERVICE_ACCOUNT منسوخ غلط"); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
// دورة كاملة: ترجع true إذا كان فيه حركة
async function once(first) {
const now = Date.now();
// الإشعار المتأخر ينتظر يومين، بعدها ما يرسل
// الأجهزة فقط: سطور سجل التعديلات محفوظة في push_subs كمان وما فيها endpoint، وما تنحذف
const devices = db.collection("push_subs").where("endpoint", ">", ""); let devs; const allDevs = async () => devs ??= (await devices.get()).docs;
const queue = [], ob = await db.collection("outbox").limit(300).get();
// الموقوف ما يستلم شيء. المدير الأساسي شغال دائما
const st = db.doc("state/notify"), last = (await st.get()).data() || {}, scan = now - (last.scan || 0) > HOUR * .9;
let members = new Map(); const loadM = async () => { if (!members.size) members = new Map((await db.collection("members").get()).docs.map(d => [d.id, d.data()])); return members; }; if (ob.size || scan) await loadM(); const active = id => id === "admin" || members.get(id)?.active === true;
const mgrs = () => ["admin", ...[...members].filter(([, m]) => m.role === "manager" && m.active).map(([id]) => id)], managers = mgrs();
for (const d of ob.docs) { const o = d.data(); if (now - o.at < 48 * HOUR) { const t = (await db.doc("tasks/" + o.task).get()).data(), q = t && o.ev === "quote" ? (await db.collection(`tasks/${o.task}/quotes`).where("at", "==", o.at).limit(1).get()).docs[0]?.data() : null, m = t && message(o, t, managers, q); if (m) for (const to of m.to) queue.push({ ...m, to });
  if (t && o.ev === "approved" && t.status === "approved" && !t.rfq) for (const x of (await db.collection("tasks").where("createdAt", "==", t.createdAt).get()).docs.concat(t.grp ? (await db.collection("tasks").where("grp", "==", t.grp).get()).docs : [])) {
    if (!isMate(t, x.data())) continue; const cur = (await x.ref.get()).data(); if (!cur?.open) continue; const up = endMate(t, cur, now); await x.ref.update(up); await x.ref.collection("msgs").doc("shared").set({ by: o.by, byName: members.get(o.by)?.name || "المدير", role: members.get(o.by)?.role || "admin", at: now, kind: "event", ev: "shared", text: t.empName });
    const m = message({ ev: "shared", by: o.by, at: now, task: x.id }, { ...cur, ...up }, managers); if (m) for (const to of m.to) queue.push({ ...m, to }); } } }
if (scan) {
  for (const d of (await db.collection("tasks").where("open", "==", true).get()).docs) { const r = reminder(d.id, d.data(), now); if (r) { queue.push(...r.msgs); await d.ref.update(r.mark); } }
  // حذف صور المهام المنتهية من 90 يوم، والسجل يبقى
  const old = await db.collection("tasks").where("purgeAt", "<=", now).limit(100).get(); let n = 0;
  for (const d of old.docs) { if (d.get("open") !== false) continue; for (const r of await d.ref.collection("photos").listDocuments()) { await r.delete(); n++; } await d.ref.update({ purgeAt: admin.firestore.FieldValue.delete() }); }
  await st.set({ scan: now }, { merge: true }); console.log("صور محذوفة:", n);
}
let busy = ob.size > 0;
if (AM) try { const x = await tenants(AM, db, now, async () => { await loadM(); return { bosses: mgrs(), active, lead: id => id === "admin" || (active(id) && ["manager", "supervisor"].includes(members.get(id).role)) }; }); busy ||= x.busy; queue.push(...x.push); if (x.tell.length) console.log("إشعارات المستأجرين:", await tellTenants(AM, x.tell, (...a) => webpush.sendNotification(...a))); } catch (e) { console.error("تعطل ربط طلبات المستأجرين:", e.code || e.message); process.exitCode = 1; }
if (first && process.env.TEST === "true") queue.push({ to: "admin", title: "إشعار تجريبي", body: "الإشعارات شغالة في مهام شركة غسان القابضة", tag: "test" });
let sent = 0, failed = 0; const by = {};
for (const m of queue) {
  if (!active(m.to)) continue;
  by[m.to] ??= (await allDevs()).filter(d => d.get("pid") === m.to);
  for (const s of by[m.to]) try { await webpush.sendNotification({ endpoint: s.get("endpoint"), keys: s.get("keys") }, JSON.stringify(m), { TTL: 86400, urgency: "high" }); sent++; } catch (e) { failed++; console.log("سبب الفشل:", e.statusCode || e.code || e.message); if ([404, 410].includes(e.statusCode)) await s.ref.delete(); }
}
for (const d of ob.docs) await d.ref.delete();
if (members.size) for (const s of await allDevs()) if (!active(s.get("pid"))) await s.ref.delete();
console.log("أجهزة المدير الأساسي:", (await allDevs()).filter(d => d.get("pid") === "admin").length, "— كل الأجهزة:", (await allDevs()).length);
console.log(`أحداث: ${ob.size}، انرسل: ${sent}، فشل: ${failed}`);
return busy;
}
const t0 = Date.now(); let last = t0;
// بعد أي حركة نبقى متصلين شوي، فالرد والطلب اللي بعدها ينتقل خلال ثواني بدل ما ينتظر تشغيل جديد
if (await once(true) && AM) {
  let dirty = false, wake = () => {}, dead = false; const kick = () => { dirty = true; wake(); }, bad = e => { console.log("انقطع الاتصال:", e.code || e.message); dead = true; wake(); }, un = [];
  // now: إذا فيه شي ينتظر من أول ما نتصل نشتغل عليه. وإلا ننتظر أول تغيير
  const on = (q, pend) => { let f = true; un.push(q.onSnapshot(s => { if (f) { f = false; if (pend && s.size) kick(); } else if (!pend || s.size) kick(); }, bad)); };
  on(db.collection("outbox").limit(20), true); on(db.collection("tevs").where("sy", "==", false), true); on(db.collection("treqs").where("del", "==", true), true); on(db.doc("tcfg/main"), false);
  on(AM.collection("rmsgs").where("sy", "==", false), true); on(AM.collection("reqs").where("del", "==", true), true); on(AM.collection("reqs").where("st", "in", ["new", "wait", "rej", "work", "done"]), false); on(AM.collection("props"), false);
  while (!dead && Date.now() - last < 180e3 && Date.now() - t0 < 480e3) {
    if (!dirty) { let tm; await Promise.race([new Promise(r => { wake = r; }), new Promise(r => { tm = setTimeout(r, 5000); })]); clearTimeout(tm); }
    if (dirty) { dirty = false; await sleep(400); if (await once(false)) last = Date.now(); }
  }
  un.forEach(f => f()); console.log("بقينا متصلين", Math.round((Date.now() - t0) / 1000), "ثانية");
}
process.exit(process.exitCode || 0);
