// يربط طلبات المستأجرين بين إدارة الأملاك (A) والمهام (M). كل حركة لها رقم، فلو انعاد التشغيل ما تتكرر
export const H = 3600e3, DAY = 24 * H, LIMIT = 500;
const OPEN = ["new", "wait", "rej", "work", "done"];
const day = t => new Date(t + 3 * H).toISOString().slice(0, 10);
export async function tenants(A, M, now, bosses, active, log = console.log) {
  const push = [], tell = [], cfg = (await M.doc("tcfg/main").get()).data() || {}, staff = (cfg.staff || []).filter(active);
  const line = r => `${r.tn}، ${r.pn} ${r.un}`, to = (l, r, title, body, tag) => [...new Set(l)].filter(active).forEach(x => push.push({ to: x, title, body, tag: "r_" + r.id + tag, task: "r_" + r.id }));
  const say = (t, r, title, body, tag) => tell.push({ t, title, body, tag: r + tag });
  const copy = async (src, dst, f) => { for (let i = 0; i < f.k; i++) { const s = await src(f.fid, i).get(); if (s.exists) await dst(f.fid, i, s.data()); } };
  const aBlob = (f, i) => A.doc(`blobs/${f}_${i}`), mPart = (f, i) => M.doc(`files/${f}/parts/${i}`);
  const toM = l => Promise.all((l || []).map(f => copy(aBlob, (id, i, d) => mPart(id, i).set({ data: d.d }), f)));
  const toA = (l, r) => Promise.all((l || []).map(f => copy(mPart, (id, i, d) => aBlob(id, i).set({ c: "reqs", pid: r, by: "maham", d: d.data }), f)));

  // 1) حركات الموظفين تنتقل للمستأجر. الملاحظة الداخلية ما تنتقل أبدا
  const evs = (await M.collection("tevs").where("sy", "==", false).get()).docs.sort((a, b) => a.get("at") - b.get("at"));
  for (const d of evs) {
    const e = d.data(), ref = A.doc("reqs/" + e.r);
    if (e.k === "note") { await d.ref.update({ sy: true }); continue; }
    if (["reply", "done"].includes(e.k)) await toA(e.ph, e.r);
    const res = await A.runTransaction(async t => {
      const s = await t.get(ref); if (!s.exists) return null; const r = s.data(), gh = r.p.startsWith("g_"), up = {}, m = { r: e.r, p: r.p, own: r.own, t: r.t, by: "s", at: e.at, ph: e.ph || [], x: e.x || "", sy: true }; let msg = null, wait = false;
      if (!OPEN.includes(r.st)) return null;
      if (e.k === "take" && r.st === "new") up.st = "work";
      if (e.k === "reply") msg = { ...m, k: "text" };
      if (e.k === "done" && ["new", "work"].includes(r.st)) {
        const c = gh ? 0 : +e.cost || 0, fr = A.doc("reqfin/" + e.r), f = gh ? null : (await t.get(fr)).data();
        // نفس قاعدة الموقع: فوق 500 ريال تحتاج موافقة المالك
        if (c > LIMIT && !(f?.ok && c <= f.est)) { t.set(fr, { p: r.p, own: r.own, as: r.as || "", est: c, ok: false, why: "" }); up.st = "wait"; wait = true; }
        else { if (!gh) { t.set(fr, { p: r.p, own: r.own, as: r.as || "", est: f?.est ?? c, cost: c, ok: !!f?.ok, why: "" }); if (c) t.set(A.doc("exps/eq_" + e.r), { p: r.p, own: r.own, d: day(e.at), a: c, note: `${r.type}، وحدة ${r.un}`, r: e.r, by: "maham", img: null }); }
          Object.assign(up, { st: "done", doneAt: now, after: [...(r.after || []), ...(e.ph || [])], rem: false }); msg = { ...m, k: "done" }; }
      }
      if (Object.keys(up).length) t.update(ref, up); if (msg) t.set(A.doc("rmsgs/" + d.id), msg); return { r: { id: e.r, ...r }, msg, wait };
    });
    await d.ref.update({ sy: true }); if (!res) continue;
    if (e.k === "assign" && e.to) to([e.to].filter(x => x !== e.by), res.r, "طلب مستأجر محول لك", `${res.r.type}: ${res.r.text}\n${line(res.r)}`, "as" + e.at);
    if (res.wait) to([e.by, ...bosses], res.r, "طلب مستأجر: التكلفة تنتظر موافقة المالك", line(res.r), "w");
    if (res.msg) say(res.r.t, e.r, res.msg.k === "done" ? "تم إنجاز طلبك" : "رد جديد على طلبك", res.msg.k === "done" ? "افتح الطلب وأكد إنه انحل، أو أعده بملاحظة" : (e.x || "صورة").slice(0, 120), res.msg.k + e.at);
  }

  // 2) الطلبات المفتوحة: الإقفال بعد 3 أيام من "تم الإنجاز"، والتذكير قبله بيوم
  const cur = new Map((await A.collection("reqs").where("st", "in", OPEN).get()).docs.map(d => [d.id, { id: d.id, ...d.data() }]));
  for (const r of cur.values()) if (r.st === "done") {
    const ref = A.doc("reqs/" + r.id); if (!r.doneAt) { r.doneAt = now; await ref.update({ doneAt: now }); continue; }
    if (now - r.doneAt >= 3 * DAY) {
      const ok = await A.runTransaction(async t => { const s = await t.get(ref); if (s.get("st") !== "done" || s.get("doneAt") !== r.doneAt) return false; t.update(ref, { st: "closed", auto: true }); t.set(A.doc(`rmsgs/auto_${r.id}_${r.doneAt}`), { r: r.id, p: r.p, own: r.own, t: r.t, by: "a", k: "auto", x: "", ph: [], at: now, sy: false }); return true; });
      if (ok) { r.st = "closed"; r.auto = true; say(r.t, r.id, "تقفل طلبك", "مرت 3 أيام من الإنجاز بدون رد، فاعتبرناه انحل. إذا رجعت المشكلة أرسل طلب جديد", "auto"); }
    } else if (!r.rem && now - r.doneAt >= 2 * DAY) { await ref.update({ rem: true }); say(r.t, r.id, "هل انحلت المشكلة؟", "باقي يوم ويتقفل طلبك لحاله. افتحه وأكد أو أعده بملاحظة", "rem"); }
  }

  // 3) نسخة الطلب في المهام
  const mine = new Map((await M.collection("treqs").where("open", "==", true).get()).docs.map(d => [d.id, { id: d.id, ...d.data() }]));
  for (const id of mine.keys()) if (!cur.has(id)) { const s = await A.doc("reqs/" + id).get(); cur.set(id, s.exists ? { id, ...s.data() } : null); }
  const ph = new Map(), onm = new Map(), person = async t => { if (!ph.has(t)) ph.set(t, (await A.doc("people/" + t).get()).data() || {}); return ph.get(t); }, owner = async o => { if (!onm.has(o)) onm.set(o, (await person(o)).name || ""); return onm.get(o); };
  for (const [id, r] of cur) {
    let q = mine.get(id); const ref = M.doc("treqs/" + id); if (!r) { await ref.update({ open: false, st: "gone", upd: now }); continue; } const open = OPEN.includes(r.st);
    if (!q) {
      const old = await ref.get(); if (old.exists) q = { id, ...old.data() };
      else {
        await toM(r.photos); const p = await person(r.t); let as = cfg.t?.[r.t] || cfg.b?.[r.p] || ""; if (!active(as)) as = "";
        q = { tn: r.tn, ph: p.phone || "", t: r.t, p: r.p, pn: r.pn, un: r.un, own: await owner(r.own[0]), gh: r.p.startsWith("g_"), type: r.type, text: r.text, urg: !!r.urg, photos: r.photos || [], at: r.at || now, st: r.st, open, as, emps: as ? [as] : staff, upd: now, took: 0 };
        await ref.create(q); q.id = id; to(as ? [as] : staff.length ? staff : bosses, q, q.urg ? "طلب مستأجر عاجل" : "طلب مستأجر جديد", `${q.type}: ${q.text}\n${line(q)}`, "new"); if (q.urg) to(bosses, q, "طلب مستأجر عاجل", `${q.type}: ${q.text}\n${line(q)}`, "new"); continue;
      }
    }
    const up = {}; if (q.st !== r.st) up.st = r.st; if (q.open !== open) up.open = open; if (!!q.auto !== !!r.auto) up.auto = !!r.auto; if (!q.as && open && JSON.stringify(q.emps) !== JSON.stringify(staff)) up.emps = staff;
    if (open && r.st === "new" && !q.took && !q.late && now - q.at >= DAY) { up.late = true; to(bosses, q, "طلب مستأجر متأخر", `مر 24 ساعة وما استلمه أحد\n${line(q)}`, "late"); }
    if (Object.keys(up).length) await ref.update({ ...up, upd: now });
  }

  // 4) كلام المستأجر ينتقل للمهام
  for (const d of (await A.collection("rmsgs").where("sy", "==", false).get()).docs) {
    const m = d.data(), s = await M.doc("treqs/" + m.r).get(); if (!s.exists) { if (now - m.at > DAY) await d.ref.update({ sy: true }); continue; } const q = { id: m.r, ...s.data() };
    await toM(m.ph); await M.doc("tevs/a_" + d.id).set({ r: m.r, by: m.by === "t" ? "tenant" : m.by === "a" ? "auto" : "amlak", byName: m.by === "t" ? q.tn : m.by === "a" ? "النظام" : "إدارة الأملاك", k: m.k, x: m.x || "", ph: m.ph || [], at: m.at, sy: true });
    await M.doc("treqs/" + m.r).update({ upd: now }); await d.ref.update({ sy: true });
    const T = { again: "المستأجر يقول المشكلة باقية", text: "رسالة من مستأجر", cancel: "المستأجر ألغى طلبه", solved: "المستأجر أكد إن المشكلة انحلت" }[m.k];
    if (m.by === "t" && T) to(q.as ? [q.as] : q.emps?.length ? q.emps : bosses, q, T, `${m.x ? m.x.slice(0, 120) + "\n" : ""}${line(q)}`, m.k + m.at);
  }

  // 5) قائمة العمائر والمستأجرين لاختيار الموظف الثابت: كل ربع ساعة، وفورا إذا كانت فاضية أو وصل نقل جديد من العقارات
  const dir = (await M.doc("tcfg/dir").get()).data(), moved = (await A.doc("sync/state").get()).data()?.at || 0;
  if (!dir?.b?.length || !dir.t?.length || moved > dir.at || now - dir.at > H / 4) {
    const [p, t] = await Promise.all([A.collection("props").get(), A.collection("people").where("kind", "==", "tenant").get()]);
    await M.doc("tcfg/dir").set({ at: now, b: p.docs.map(d => ({ id: d.id, n: d.get("name") })), t: t.docs.filter(d => d.get("ps")?.length).map(d => ({ id: d.id, n: d.get("name"), b: d.get("ps") })) });
  }
  log(`طلبات المستأجرين: مفتوحة ${[...cur.values()].filter(r => r && OPEN.includes(r.st)).length}، حركات ${evs.length}`);
  return { push, tell };
}
// إشعارات المستأجر على جواله
export async function tellTenants(A, tell, send) {
  const by = {}; let ok = 0;
  for (const m of tell) {
    by[m.t] ??= (await A.collection("push_subs").where("ref", "==", m.t).get()).docs;
    for (const s of by[m.t]) try { await send({ endpoint: s.get("endpoint"), keys: s.get("keys") }, JSON.stringify(m), { TTL: 86400, urgency: "high" }); ok++; } catch (e) { if ([404, 410].includes(e.statusCode)) await s.ref.delete(); }
  }
  return ok;
}
