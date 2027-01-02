import admin from "firebase-admin"; import webpush from "web-push"; import crypto from "node:crypto";
const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT); admin.initializeApp({ credential: admin.credential.cert(sa) }); const db = admin.firestore();
const priv = crypto.createHash("sha256").update("tasks-vapid|" + sa.private_key).digest(), dh = crypto.createECDH("prime256v1"); dh.setPrivateKey(priv);
webpush.setVapidDetails("https://github.com", dh.getPublicKey().toString("base64url"), priv.toString("base64url"));
const members = new Map((await db.collection("members").get()).docs.map(d => [d.id, d.data()])), active = id => id === "admin" || members.get(id)?.active === true;
const devs = (await db.collection("push_subs").where("endpoint", ">", "").get()).docs, open = (await db.collection("treqs").where("open", "==", true).get()).docs.filter(d => !d.get("del"));
console.log("OUT open", open.length); if (open.length !== 1) process.exit(1);
const q = open[0].data(), id = open[0].id, ev = (await db.collection("tevs").where("r", "==", id).get()).docs.map(d => d.data()).sort((a, b) => a.at - b.at);
const crew = q.as ? [q.as, ...(q.emps || [])] : q.emps || [], took = q.took ? ev.filter(e => e.k === "take").map(e => e.by).slice(-1) : [], who = [...new Set([...crew, ...took])].filter(active);
const t = ev.filter(e => e.by === "tenant" && ["text", "again"].includes(e.k)).pop();
console.log("OUT people", who.length, "assigned", !!q.as, "took", !!q.took, "takerInCrew", took.every(x => crew.includes(x)), "tenantMsg", !!t, "answeredAfter", !!t && ev.some(e => e.at > t.at && ["reply", "done"].includes(e.k)));
let n = 0; for (const p of who) { n++; const l = devs.filter(d => d.get("pid") === p); let ok = 0, bad = 0;
  for (const s of l) try { await webpush.sendNotification({ endpoint: s.get("endpoint"), keys: s.get("keys") }, JSON.stringify({ title: "رسالة من مستأجر", body: `${(t?.x || q.text || "").slice(0, 120)}\n${q.tn}، ${q.pn} ${q.un}`, tag: `r_${id}now`, task: "r_" + id }), { TTL: 86400, urgency: "high" }); ok++; } catch (e) { bad++; console.log("OUT err", e.statusCode || e.code); }
  console.log("OUT person", n, "role", members.get(p)?.role || "admin", "devices", l.length, "ok", ok, "bad", bad); }
process.exit(0);
