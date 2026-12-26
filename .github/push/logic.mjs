export const HOUR = 3600e3;
// مين يستلم الإشعار ووش نصه
// managers: المدراء الشغالين مع المدير الأساسي، يوصلهم طلب الاعتماد إذا ما تحدد معتمد
export function message(o, t, managers = []) {
  const to = ["created", "edited", "approved", "rejected", "returned", "cancelled", "lost"].includes(o.ev) ? t.emp : ["review", "blocked"].includes(o.ev) ? (t.apv?.length ? t.apv : t.mgr ? [t.by, ...managers] : t.by) : o.by === t.emp ? t.by : t.emp;
  const list = [...new Set([to].flat())].filter(x => x !== o.by && !(["review", "blocked"].includes(o.ev) && x === t.emp)); if (!list.length) return null;
  const title = { created: t.urgent ? "مهمة عاجلة جديدة" : "مهمة جديدة", edited: "تعديل على مهمتك", approved: "تم اعتماد مهمتك", rejected: "تم رفض مهمتك", returned: "رجعت لك المهمة", cancelled: "تم إلغاء المهمة", review: "مهمة تنتظر اعتمادك", blocked: "مهمة متعذرة", msg: "رسالة جديدة على مهمة", lost: "تم اختيار سعر ثاني", ...(t.rfq ? { created: "طلب تسعير جديد", review: "وصلت تسعيرة تنتظر اعتمادك", approved: "تم اعتماد تسعيرتك", rejected: "تم رفض تسعيرتك" } : {}) }[o.ev];
  return title ? { to: list, title, body: `${t.title}\n${t.placeName}`, tag: o.task + o.ev, task: o.task } : null;
}
// التذكير قبل الموعد بثلاث ساعات، ثم عند التأخير (للموظف ولمن كلفه)
export function reminder(id, t, now) {
  if (!["new", "doing", "rejected"].includes(t.status)) return null;
  // تكرار جاء يومه: إشعار مهمة جديدة
  if (t.showAt && !t.shownAt) return t.showAt <= now ? { mark: { shownAt: now }, msgs: [{ to: t.emp, title: "مهمة جديدة", body: `${t.title}\n${t.placeName}`, tag: id + "new", task: id }] } : null;
  if (!t.due) return null;
  if (t.due < now) return t.lateAt ? null : { mark: { lateAt: now }, msgs: [...new Set([t.emp, t.by])].map(to => ({ to, title: "مهمة متأخرة", body: `${t.title}\n${t.placeName}`, tag: id + "late", task: id })) };
  // المهمة القصيرة يكفيها إشعار التكليف
  if (t.due - now <= 3 * HOUR && !t.soonAt && t.due - (t.showAt || t.createdAt || 0) > 4 * HOUR) return { mark: { soonAt: now }, msgs: [{ to: t.emp, title: "قرب موعد مهمتك", body: `${t.title}\n${t.placeName}`, tag: id + "soon", task: id }] };
  return null;
}
