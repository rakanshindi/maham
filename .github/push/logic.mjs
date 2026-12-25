export const HOUR = 3600e3;
// مين يستلم الإشعار ووش نصه
export function message(o, t) {
  const to = ["created", "edited", "approved", "rejected", "returned", "cancelled"].includes(o.ev) ? t.emp : ["review", "blocked"].includes(o.ev) ? t.by : o.by === t.emp ? t.by : t.emp;
  if (to === o.by) return null;
  const title = { created: t.urgent ? "مهمة عاجلة جديدة" : "مهمة جديدة", edited: "تعديل على مهمتك", approved: "انعتمدت مهمتك", rejected: "انرفضت مهمتك", returned: "رجعت لك المهمة", cancelled: "انلغت المهمة", review: "مهمة تنتظر اعتمادك", blocked: "مهمة متعذرة", msg: "رسالة جديدة على مهمة" }[o.ev];
  return title ? { to, title, body: `${t.title}\n${t.placeName}`, tag: o.task + o.ev, task: o.task } : null;
}
// التذكير قبل الموعد بثلاث ساعات، ثم عند التأخير (للموظف ولمن كلفه)
export function reminder(id, t, now) {
  if (!["new", "doing", "rejected"].includes(t.status)) return null;
  if (t.due < now) return t.lateAt ? null : { mark: { lateAt: now }, msgs: [...new Set([t.emp, t.by])].map(to => ({ to, title: "مهمة متأخرة", body: `${t.title}\n${t.placeName}`, tag: id + "late", task: id })) };
  if (t.due - now <= 3 * HOUR && !t.soonAt) return { mark: { soonAt: now }, msgs: [{ to: t.emp, title: "قرب موعد مهمتك", body: `${t.title}\n${t.placeName}`, tag: id + "soon", task: id }] };
  return null;
}
