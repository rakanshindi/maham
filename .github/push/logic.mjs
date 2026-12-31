export const HOUR = 3600e3;
// مين يستلم الإشعار ووش نصه
// managers: المدراء الشغالين مع المدير الأساسي، يوصلهم طلب الاعتماد إذا ما تحدد معتمد
// q: التسعيرة نفسها، لإشعار كل تسعيرة
export function message(o, t, managers = [], q = null) {
  const to = ["created", "edited", "approved", "rejected", "returned", "cancelled", "lost", "shared"].includes(o.ev) ? t.emp : ["review", "blocked", "quote"].includes(o.ev) ? (t.apv?.length ? t.apv : t.mgr ? [t.by, ...managers] : t.by) : o.by === t.emp ? t.by : t.emp;
  const list = [...new Set([to].flat())].filter(x => x !== o.by && !(["review", "blocked", "quote"].includes(o.ev) && x === t.emp)); if (!list.length) return null;
  const title = { created: t.urgent ? "مهمة عاجلة جديدة" : "مهمة جديدة", edited: "تعديل على مهمتك", approved: "تم اعتماد مهمتك", rejected: "تم رفض مهمتك", returned: "رجعت لك المهمة", cancelled: "تم إلغاء المهمة", review: "مهمة تنتظر اعتمادك", blocked: "مهمة متعذرة", msg: "رسالة جديدة على مهمة", lost: "تم اختيار سعر ثاني", shared: `خلصها ${t.pick || "زميلك"}، انتهت عندك`, ...(t.rfq ? { created: "طلب تسعير جديد", quote: `تسعيرة جديدة من ${t.empName}`, review: `${t.empName} خلص التسعير وينتظر اعتمادك`, approved: "تم اعتماد تسعيرتك", rejected: "تم رفض تسعيرتك" } : {}) }[o.ev];
  if (o.ev === "quote") { if (!title || !t.open || !q) return null; const p = Math.round(q.price * (q.vat ? 1 : 1.15) * 100) / 100; return { to: list, title, body: `${q.shop}، ${p.toLocaleString("en-US")} ريال شامل الضريبة\n${t.title}`, tag: o.task + o.ev + o.at, task: o.task }; }
  return title ? { to: list, title, body: `${t.title}\n${t.placeName}`, tag: o.task + o.ev, task: o.task } : null;
}
// اعتماد نسخة من مهمة مشتركة ينهي النسخ المفتوحة الباقية (لو المعتمد ما يشوفها كلها)
export const isMate = (t, x) => !t.rfq && !x.rfq && x.open === true && x.emp !== t.emp && (t.grp ? x.grp === t.grp : !x.grp && x.by === t.by && x.title === t.title && x.createdAt === t.createdAt);
export const endMate = (t, x, now, days = 90) => ({ status: "cancelled", pick: t.empName, was: x.status, statusAt: now, updatedAt: now, open: false, closedAt: now, closedMonth: new Date(now + 3 * HOUR).toISOString().slice(0, 7), purgeAt: now + days * 24 * HOUR });
// التذكير قبل الموعد بثلاث ساعات، ثم عند التأخير (للموظف ولمن كلفه)
export function reminder(id, t, now) {
  if (!["new", "doing", "rejected"].includes(t.status)) return null;
  // تكرار جاء يومه: إشعار مهمة جديدة
  // إشعارها 7 الصبح في يومها، أو قبل الموعد بساعتين إذا كان أبكر. showAt هو أول اليوم بتوقيت السعودية
  const say = t.showAt ? Math.max(t.showAt, Math.min(t.showAt + 7 * HOUR, (t.due || Infinity) - 2 * HOUR)) : 0;
  if (t.showAt && !t.shownAt) return say <= now ? { mark: { shownAt: now }, msgs: [{ to: t.emp, title: "مهمة جديدة", body: `${t.title}\n${t.placeName}`, tag: id + "new", task: id }] } : null;
  if (!t.due) return null;
  if (t.due < now) return t.lateAt ? null : { mark: { lateAt: now }, msgs: [...new Set([t.emp, t.by])].map(to => ({ to, title: "مهمة متأخرة", body: `${t.title}\n${t.placeName}`, tag: id + "late", task: id })) };
  // المهمة القصيرة يكفيها إشعار التكليف
  if (t.due - now <= 3 * HOUR && !t.soonAt && t.due - (say || t.createdAt || 0) > 4 * HOUR) return { mark: { soonAt: now }, msgs: [{ to: t.emp, title: "قرب موعد مهمتك", body: `${t.title}\n${t.placeName}`, tag: id + "soon", task: id }] };
  return null;
}
