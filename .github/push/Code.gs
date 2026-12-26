// منبه إشعارات المهام: يشغل الإرسال في GitHub فور أي حركة، وكل 5 دقايق احتياط.
// مفتاح GitHub ينحفظ في "خصائص النص البرمجي" باسم GITHUB_TOKEN، ولا ينكتب هنا أبدا.
var URL_ = "https://api.github.com/repos/rakanshindi/maham/actions/workflows/notify.yml/dispatches";

function fire_() {
  var token = PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN");
  if (!token) return "ناقص المفتاح GITHUB_TOKEN";
  var r = UrlFetchApp.fetch(URL_, {
    method: "post", contentType: "application/json", muteHttpExceptions: true,
    headers: { Authorization: "Bearer " + token.trim(), Accept: "application/vnd.github+json" },
    payload: JSON.stringify({ ref: "main" })
  });
  var c = r.getResponseCode();
  return c >= 200 && c < 300 ? "تمام" : "رفض GitHub المفتاح: " + c;
}

// من الموقع: ما ياخذ أي بيانات، بس ينبه. وله حد عشان ما ينساء استخدامه
function doPost() {
  var cache = CacheService.getScriptCache();
  if (cache.get("wait")) return out_("wait");
  cache.put("wait", "1", 10);
  var hour = "h" + Math.floor(Date.now() / 3600000), n = Number(cache.get(hour) || 0);
  if (n >= 120) return out_("limit");
  cache.put(hour, String(n + 1), 3700);
  return out_(fire_() === "تمام" ? "ok" : "error");
}
function out_(s) { return ContentService.createTextOutput(s); }

// احتياط كل 5 دقايق
function every5() { var r = fire_(); if (r !== "تمام") throw new Error(r); }

// يشتغل مرة وحدة: يركب المؤقت ويجرب المفتاح
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("every5").timeBased().everyMinutes(5).create();
  Logger.log("المؤقت شغال كل 5 دقايق. تجربة المفتاح: " + fire_());
}
