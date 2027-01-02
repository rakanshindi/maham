// يربط طلبات المستأجرين بين إدارة الأملاك (A) والمهام (M). كل حركة لها رقم، فلو انعاد التشغيل ما تتكرر
export const H = 3600e3, DAY = 24 * H, LIMIT = 500, TM = 20;
const OPEN = ["new", "wait", "rej", "work", "done"];
const REF = ["new", "wait", "rej", "work"]; // الحالات اللي ينرفض منها الطلب
const back = r => ({ st: r.was || "new", was: "", refAt: 0 }); // إعادة الفتح ترجعه لحالته قبل الرفض
const day = t => new Date(t + 3 * H).toISOString().slice(0, 10);
// كل اللي الطلب عندهم: as أولهم، وemps كلهم
const crew = q => q?.as ? [...new Set([q.as, ...(q.emps || [])])] : [];
// تأخر الطلب: مدة الاستلام ومدة الإنجاز، والعاجل أقصر. كل مرحلة لها إشعار واحد
const WAIT = { take: DAY, fin: 3 * DAY }, FAST = { take: 3 * H, fin: DAY }, LATE_FROM = Date.parse("2027-01-02T09:00:00+03:00"); // أول تشغيل ما يزعج أحد بالليل
// q نسخة المهام، st حالة الطلب. asAt وقت آخر تحويل، وwkAt وقت رجوعه للشغل. يرجع المرحلة إذا تأخرت وما انرسل إشعارها
export function lateOf(q, st, now) {
  if (now < LATE_FROM || !["new", "work"].includes(st)) return null;
  const fin = !!q.took || (st === "work" && !q.asAt), lim = q.urg ? FAST : WAIT;
  const from = fin ? Math.max(q.took || 0, q.wkAt || 0) || q.at : Math.max(q.at || 0, q.asAt || 0, q.wkAt || 0);
  if (now - from < (fin ? lim.fin : lim.take) || (fin ? q.finLate === from : q.takeLate === from || (q.late && from === q.at))) return null;
  return { fin, from };
}
// who: يقرأ قائمة الموظفين، وما يشتغل إلا إذا فيه طلب أو حركة (توفير في القراءات)
export async function tenants(A, M, now, who, log = console.log) {
  const push = [], tell = [], gone = new Set();
  // حذف نهائي من المدير الرئيسي، من أي موقع: ينحذف من الاثنين بصوره ومحادثته
  for (const db of [M.collection("treqs"), A.collection("reqs")]) for (const d of (await db.where("del", "==", true).get()).docs) gone.add(d.id);
  for (const id of gone) await purge(A, M, id);
  const cfg = (await M.doc("tcfg/main").get()).data() || {}, again = Object.entries(cfg.reopen || {});
  const evs = (await M.collection("tevs").where("sy", "==", false).get()).docs.sort((a, b) => a.get("at") - b.get("at"));
  const opens = (await A.collection("reqs").where("st", "in", OPEN).get()).docs, mineDocs = (await M.collection("treqs").where("open", "==", true).get()).docs, says = (await A.collection("rmsgs").where("sy", "==", false).get()).docs;
  if (!evs.length && !opens.length && !mineDocs.length && !says.length && !again.length) { await dirs(A, M, now); log(`طلبات المستأجرين: ما فيه جديد${gone.size ? `، انحذف ${gone.size}` : ""}`); return { push, tell, busy: gone.size > 0 }; }
  const { bosses, active, lead } = await who(), staff = (cfg.staff || []).filter(active);
  const line = r => `${r.tn}، ${r.pn} ${r.un}`, to = (l, r, title, body, tag) => [...new Set(l)].filter(active).forEach(x => push.push({ to: x, title, body, tag: "r_" + r.id + tag, task: "r_" + r.id }));
  const say = (t, r, title, body, tag) => tell.push({ t, title, body, tag: r + tag });
  const copy = async (src, dst, f) => { for (let i = 0; i < f.k; i++) { const s = await src(f.fid, i).get(); if (s.exists) await dst(f.fid, i, s.data()); } };
  const aBlob = (f, i) => A.doc(`blobs/${f}_${i}`), mPart = (f, i) => M.doc(`files/${f}/parts/${i}`);
  const toM = l => Promise.all((l || []).map(f => copy(aBlob, (id, i, d) => mPart(id, i).set({ data: d.d }), f)));
  const toA = (l, r) => Promise.all((l || []).map(f => copy(mPart, (id, i, d) => aBlob(id, i).set({ c: "reqs", pid: r, by: "maham", d: d.data }), f)));

  const refused = (r, id, x, at) => say(r.t, id, "انرفض طلبك", `السبب: ${x.slice(0, 120)}`, "refuse" + at), opened = (r, id, at) => say(r.t, id, "انفتح طلبك من جديد", `${r.type}: ${r.text}`, "reopen" + at);

  // 1) حركات الموظفين تنتقل للمستأجر. الملاحظة الداخلية ما تنتقل أبدا
  for (const d of evs) {
    let e = d.data(); const ref = A.doc("reqs/" + e.r), via = e.k === "note" && ["reply", "done"].includes(e.v);
    // رد أو إنجاز من الموظف الثاني على نفس الطلب: يتنفذ إذا الطلب مفتوح وعنده
    if (via) { const q = (await M.doc("treqs/" + e.r).get()).data(); if (!q?.open || !active(e.by) || !crew(q).includes(e.by)) { await d.ref.update({ sy: true, fail: true }); continue; } e = { ...e, k: e.v, no: false }; }
    if (e.k === "note") { await d.ref.update({ sy: true }); continue; }
    // الرفض (رد عليه علامة no) للمدراء والمشرفين فقط
    if (e.no && !(lead(e.by) && e.x)) { await d.ref.update({ sy: true, fail: true }); continue; }
    if (["reply", "done"].includes(e.k)) await toA(e.ph, e.r);
    const res = await A.runTransaction(async t => {
      const s = await t.get(ref); if (!s.exists) return null; const r = s.data(), gh = r.p.startsWith("g_"), up = {}, m = { r: e.r, p: r.p, own: r.own, t: r.t, by: "s", at: e.at, ph: e.ph || [], x: e.x || "", sy: true }; let msg = null, wait = false;
      if (e.no && r.st === "refused" && (await t.get(A.doc("rmsgs/" + d.id))).exists) return { r: { id: e.r, ...r } }; // انرفض في تشغيل سابق انقطع
      if (!OPEN.includes(r.st)) return null;
      if (e.k === "take" && r.st === "new") up.st = "work";
      if (e.no) { if (!REF.includes(r.st)) return null; Object.assign(up, { st: "refused", was: r.st, refAt: now }); msg = { ...m, k: "refuse" }; }
      else if (e.k === "reply") msg = { ...m, k: "text" };
      if (e.k === "done" && ["new", "work"].includes(r.st)) {
        const c = gh ? 0 : +e.cost || 0, fr = A.doc("reqfin/" + e.r), f = gh ? null : (await t.get(fr)).data();
        // نفس قاعدة الموقع: فوق 500 ريال تحتاج موافقة المالك
        if (c > LIMIT && !(f?.ok && c <= f.est)) { t.set(fr, { p: r.p, own: r.own, as: r.as || "", est: c, ok: false, why: "" }); up.st = "wait"; wait = true; }
        else { if (!gh) { t.set(fr, { p: r.p, own: r.own, as: r.as || "", est: f?.est ?? c, cost: c, ok: !!f?.ok, why: "" }); if (c) t.set(A.doc("exps/eq_" + e.r), { p: r.p, own: r.own, d: day(e.at), a: c, note: `${r.type}، وحدة ${r.un}`, r: e.r, by: "maham", img: null }); }
          Object.assign(up, { st: "done", doneAt: now, after: [...(r.after || []), ...(e.ph || [])], rem: false }); msg = { ...m, k: "done" }; }
      }
      if (Object.keys(up).length) t.update(ref, up); if (msg) t.set(A.doc("rmsgs/" + d.id), msg); return { r: { id: e.r, ...r }, msg, wait };
    });
    await d.ref.update({ sy: true, ...((e.no || via) && !res ? { fail: true } : via ? { k: e.k } : {}) }); if (!res) continue;
    if (e.no) { refused(res.r, e.r, e.x, e.at); const q = (await M.doc("treqs/" + e.r).get()).data(); to(crew(q).filter(x => x !== e.by), { id: e.r, ...q }, "انرفض طلب مستأجر عندك", `${e.x.slice(0, 120)}\n${line(q || res.r)}`, "no" + e.at); continue; }
    if (e.k === "assign" && e.to) to([e.to].filter(x => x !== e.by), res.r, "طلب مستأجر محول لك", `${res.r.type}: ${res.r.text}\n${line(res.r)}`, "as" + e.at);
    if (res.wait) to([e.by, ...bosses], res.r, "طلب مستأجر: التكلفة تنتظر موافقة المالك", line(res.r), "w");
    if (res.msg) say(res.r.t, e.r, res.msg.k === "done" ? "تم إنجاز طلبك" : "رد جديد على طلبك", res.msg.k === "done" ? "افتح الطلب وأكد إنه انحل، أو أعده بملاحظة" : (e.x || "صورة").slice(0, 120), res.msg.k + e.at);
  }

  // إعادة فتح المرفوض من المهام. ra رقم الرفض نفسه، فلو انعاد التشغيل ما تتكرر
  for (const [id, o] of again) {
    const ref = A.doc("reqs/" + id), r = await A.runTransaction(async t => { const s = await t.get(ref), r = s.data(); if (!r || r.st !== "refused" || r.refAt !== o.ra) return null; t.update(ref, back(r)); t.set(A.doc(`rmsgs/re_${id}_${o.ra}`), { r: id, p: r.p, own: r.own, t: r.t, by: "s", k: "reopen", x: "", ph: [], at: o.at, sy: true }); return r; });
    if (r) { await M.doc(`tevs/re_${id}_${o.ra}`).set({ r: id, by: o.by, byName: o.byName, k: "reopen", x: "", ph: [], at: o.at, sy: true }); opened(r, id, o.at); const q = (await M.doc("treqs/" + id).get()).data(); if (q) to(crew(q).filter(x => x !== o.by), { id, ...q }, "انفتح طلب مستأجر عندك من جديد", `${q.type}: ${q.text}\n${line(q)}`, "re" + o.at); }
    await M.runTransaction(async t => { const c = M.doc("tcfg/main"), l = { ...((await t.get(c)).data()?.reopen || {}) }; if (l[id]?.ra === o.ra) { delete l[id]; t.update(c, { reopen: l }); } });
  }

  // 2) الطلبات المفتوحة: الإقفال بعد 3 أيام من "تم الإنجاز"، والتذكير قبله بيوم
  const moved = new Map(evs.map(d => d.data()).filter(e => e.k === "assign" && e.to).map(e => [e.r, e.at]));
  const cur = new Map((evs.length || again.length ? (await A.collection("reqs").where("st", "in", OPEN).get()).docs : opens).map(d => [d.id, { id: d.id, ...d.data() }]));
  for (const r of cur.values()) if (r.st === "done") {
    const ref = A.doc("reqs/" + r.id); if (!r.doneAt) { r.doneAt = now; await ref.update({ doneAt: now }); continue; }
    if (now - r.doneAt >= 3 * DAY) {
      const ok = await A.runTransaction(async t => { const s = await t.get(ref); if (s.get("st") !== "done" || s.get("doneAt") !== r.doneAt) return false; t.update(ref, { st: "closed", auto: true }); t.set(A.doc(`rmsgs/auto_${r.id}_${r.doneAt}`), { r: r.id, p: r.p, own: r.own, t: r.t, by: "a", k: "auto", x: "", ph: [], at: now, sy: false }); return true; });
      if (ok) { r.st = "closed"; r.auto = true; say(r.t, r.id, "تقفل طلبك", "مرت 3 أيام من الإنجاز بدون رد، فاعتبرناه انحل. إذا رجعت المشكلة أرسل طلب جديد", "auto"); }
    } else if (!r.rem && now - r.doneAt >= 2 * DAY) { await ref.update({ rem: true }); say(r.t, r.id, "هل انحلت المشكلة؟", "باقي يوم ويتقفل طلبك لحاله. افتحه وأكد أو أعده بملاحظة", "rem"); }
  }

  // 3) نسخة الطلب في المهام
  const mine = new Map(mineDocs.map(d => [d.id, { id: d.id, ...d.data() }]));
  for (const id of mine.keys()) if (!cur.has(id)) { const s = await A.doc("reqs/" + id).get(); cur.set(id, s.exists ? { id, ...s.data() } : null); }
  const ph = new Map(), onm = new Map(), person = async t => { if (!ph.has(t)) ph.set(t, (await A.doc("people/" + t).get()).data() || {}); return ph.get(t); }, owner = async o => { if (!onm.has(o)) onm.set(o, (await person(o)).name || ""); return onm.get(o); };
  for (const [id, r] of cur) {
    let q = mine.get(id); const ref = M.doc("treqs/" + id); if (!r) { await ref.update({ open: false, st: "gone", upd: now }); continue; } const open = OPEN.includes(r.st);
    if (!q) {
      const old = await ref.get(); if (old.exists) q = { id, ...old.data() };
      else {
        await toM(r.photos); const p = await person(r.t); let as = cfg.t?.[r.t] || cfg.b?.[r.p] || ""; if (!active(as)) as = "";
        q = { tn: r.tn, ph: p.phone || "", t: r.t, p: r.p, pn: r.pn, un: r.un, own: await owner(r.own[0]), gh: r.p.startsWith("g_"), type: r.type, text: r.text, urg: !!r.urg, photos: r.photos || [], at: r.at || now, st: r.st, open, as, emps: as ? [as] : staff, upd: now, took: 0, tm: [] };
        await ref.create(q); q.id = id; to(as ? [as] : staff.length ? staff : bosses, q, q.urg ? "طلب مستأجر عاجل" : "طلب مستأجر جديد", `${q.type}: ${q.text}\n${line(q)}`, "new"); if (q.urg) to(bosses, q, "طلب مستأجر عاجل", `${q.type}: ${q.text}\n${line(q)}`, "new"); continue;
      }
    }
    // tm أوقات آخر رسايل المستأجر، عشان علامة الجديد في الموقع. الطلب القديم تنعبى له مرة وحدة من محادثته
    const up = {}; if (open && !q.tm) up.tm = (await M.collection("tevs").where("r", "==", id).get()).docs.filter(d => d.get("by") === "tenant").map(d => d.get("at")).sort((a, b) => a - b).slice(-TM);
    if (q.st !== r.st) up.st = r.st; if (q.open !== open) { up.open = open; if (open) Object.assign(up, { late: false, wkAt: now }); } if ((q.refAt || 0) !== (r.refAt || 0)) up.refAt = r.refAt || 0; if (!!q.auto !== !!r.auto) up.auto = !!r.auto; if (!q.as && open && JSON.stringify(q.emps) !== JSON.stringify(staff)) up.emps = staff;
    if (up.st && ["new", "work"].includes(r.st)) Object.assign(up, { wkAt: now, asAt: 0 }); if (moved.has(id)) up.asAt = moved.get(id);
    const n = { ...q, ...up }, L = open && lateOf(n, r.st, now);
    if (L) { up[L.fin ? "finLate" : "takeLate"] = L.from; const t = L.fin ? (q.urg ? "مر يوم" : "مرت 3 أيام") : (q.urg ? "مرت 3 ساعات" : "مر 24 ساعة"); to([...(n.as ? crew(n) : n.emps || []), ...bosses], q, q.urg ? "طلب مستأجر عاجل متأخر" : "طلب مستأجر متأخر", `${t} ${L.fin ? "وما انضغط تم الإنجاز" : "وما استلمه أحد"}\n${line(q)}`, (L.fin ? "fin" : "late") + L.from); }
    if (Object.keys(up).length) await ref.update({ ...up, upd: now });
  }

  // 4) كلام المستأجر ينتقل للمهام
  for (const d of (await A.collection("rmsgs").where("sy", "==", false).get()).docs) {
    const m = d.data(), s = await M.doc("treqs/" + m.r).get(); if (!s.exists) { if (now - m.at > DAY) await d.ref.update({ sy: true }); continue; } const q = { id: m.r, ...s.data() };
    await toM(m.ph); await M.doc("tevs/a_" + d.id).set({ r: m.r, by: m.by === "t" ? "tenant" : m.by === "a" ? "auto" : "amlak", byName: m.by === "t" ? q.tn : m.by === "a" ? "النظام" : "إدارة الأملاك", k: m.k, x: m.x || "", ph: m.ph || [], at: m.at, sy: true });
    await M.doc("treqs/" + m.r).update({ upd: now, ...(m.by === "t" ? { tm: [...new Set([...(q.tm || []), m.at])].sort((a, b) => a - b).slice(-TM) } : {}) }); await d.ref.update({ sy: true });
    const T = { again: "المستأجر يقول المشكلة باقية", text: "رسالة من مستأجر", cancel: "المستأجر ألغى طلبه", solved: "المستأجر أكد إن المشكلة انحلت" }[m.k];
    if (m.by === "s" && ["refuse", "reopen"].includes(m.k)) { m.k === "refuse" ? refused(m, m.r, m.x, m.at) : opened({ ...q, t: m.t }, m.r, m.at); if (q.as) to(crew(q), q, m.k === "refuse" ? "انرفض طلب مستأجر عندك" : "انفتح طلب مستأجر عندك من جديد", `${m.x ? m.x.slice(0, 120) + "\n" : ""}${line(q)}`, m.k + m.at); }
    // كلام المستأجر يوصل للي عنده الطلب وللمدراء كلهم
    if (m.by === "t" && T) to([...(q.as ? crew(q) : q.emps || []), ...bosses], q, T, `${m.x ? m.x.slice(0, 120) + "\n" : ""}${line(q)}`, m.k + m.at);
  }

  // 5) قائمة العمائر والمستأجرين لاختيار الموظف الثابت: كل ربع ساعة، وفورا إذا كانت فاضية أو وصل نقل جديد من العقارات
  await dirs(A, M, now);
  log(`طلبات المستأجرين: مفتوحة ${[...cur.values()].filter(r => r && OPEN.includes(r.st)).length}، حركات ${evs.length}${gone.size ? `، انحذف ${gone.size}` : ""}`);
  return { push, tell, busy: !!(gone.size || evs.length || again.length || says.length || push.length || tell.length) };
}
// قائمة العقارات والمستأجرين لاختيار الموظف الثابت. العقارات تنقارن كل مرة، والمستأجرين إذا تغير شي أو كل ربع ساعة
async function dirs(A, M, now) {
  const ref = M.doc("tcfg/dir"), [d0, st, p] = await Promise.all([ref.get(), A.doc("sync/state").get(), A.collection("props").get()]), dir = d0.data(), b = p.docs.map(d => ({ id: d.id, n: d.get("name"), o: Object.values(d.get("on") || {}).join(" و ") }));
  if (dir?.t?.length && JSON.stringify(dir.b) === JSON.stringify(b) && (st.data()?.at || 0) <= dir.at && now - dir.at <= H / 4) return;
  const t = (await A.collection("people").where("kind", "==", "tenant").get()).docs.filter(d => d.get("ps")?.length).map(d => ({ id: d.id, n: d.get("name"), b: d.get("ps") }));
  await ref.set({ at: now, b, t });
  // العقار أو المستأجر اللي انحذف يتشال تحديد موظفه
  const c = (await M.doc("tcfg/main").get()).data(); if (!c || !b.length) return; const up = {};
  for (const [k, l] of [["b", b], ["t", t]]) { const ids = new Set(l.map(x => x.id)), keep = Object.fromEntries(Object.entries(c[k] || {}).filter(([id]) => ids.has(id))); if (Object.keys(keep).length !== Object.keys(c[k] || {}).length) up[k] = keep; }
  if (Object.keys(up).length) await M.doc("tcfg/main").update(up);
}
async function purge(A, M, id) {
  const [r, q, ms, ev, ex] = await Promise.all([A.doc("reqs/" + id).get(), M.doc("treqs/" + id).get(), A.collection("rmsgs").where("r", "==", id).get(), M.collection("tevs").where("r", "==", id).get(), A.collection("exps").where("r", "==", id).get()]), f = new Map();
  for (const x of [...(r.data()?.photos || []), ...(r.data()?.after || []), ...(q.data()?.photos || []), ...ms.docs.flatMap(d => d.get("ph") || []), ...ev.docs.flatMap(d => d.get("ph") || []), ...ex.docs.map(d => d.get("img"))]) if (x?.fid) f.set(x.fid, x.k);
  for (const [fid, k] of f) for (let i = 0; i < k; i++) { await A.doc(`blobs/${fid}_${i}`).delete(); await M.doc(`files/${fid}/parts/${i}`).delete(); }
  // الطلب نفسه آخر شي، عشان لو توقف النص يكمل المرة الجاية
  for (const d of [...ms.docs, ...ev.docs, ...ex.docs]) await d.ref.delete(); await A.doc("reqfin/" + id).delete(); await A.doc("reqs/" + id).delete(); await M.doc("treqs/" + id).delete();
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
