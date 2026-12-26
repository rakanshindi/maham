// منبه الإشعارات لثلاثة مواقع: مهام الموظفين (m) وغسان 1 (g) وأساسي (a). يشغل الإرسال في GitHub فور أي حركة، وكل 5 دقايق احتياط.
// مفتاح GitHub ينحفظ في "خصائص النص البرمجي" باسم GITHUB_TOKEN، ولا ينكتب هنا أبدا.
var SITES = { m: "maham/actions/workflows/notify.yml", g: "GHASSAN1/actions/workflows/remind.yml", a: "asasi/actions/workflows/remind.yml" };

function fire_(site) {
  var token = PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN");
  if (!token) return "ناقص المفتاح GITHUB_TOKEN";
  try {
    var r = UrlFetchApp.fetch("https://api.github.com/repos/rakanshindi/" + SITES[site] + "/dispatches", {
      method: "post", contentType: "application/json", muteHttpExceptions: true,
      headers: { Authorization: "Bearer " + token.trim(), Accept: "application/vnd.github+json" },
      payload: JSON.stringify({ ref: "main" })
    });
    var c = r.getResponseCode();
    return c >= 200 && c < 300 ? "تمام" : "رفض GitHub المفتاح: " + c;
  } catch (e) { return "تعذر الاتصال"; }
}

// من الموقع: ما ياخذ أي بيانات، بس ينبه. ولكل موقع حد لحاله عشان ما ينساء استخدامه
function doPost(e) {
  var s = e && e.parameter && e.parameter.s, site = s === "g" || s === "a" ? s : "m", cache = CacheService.getScriptCache();
  if (cache.get("wait" + site)) return out_("wait");
  cache.put("wait" + site, "1", 10);
  var hour = site + Math.floor(Date.now() / 3600000), n = Number(cache.get(hour) || 0);
  if (n >= 120) return out_("limit");
  cache.put(hour, String(n + 1), 3700);
  return out_(fire_(site) === "تمام" ? "ok" : "error");
}
function out_(s) { return ContentService.createTextOutput(s); }

// احتياط كل 5 دقايق للمواقع كلها، ولو تعطل واحد يشتغل الثاني
function every5() {
  var bad = Object.keys(SITES).map(function (s) { return [s, fire_(s)]; }).filter(function (x) { return x[1] !== "تمام"; });
  if (bad.length) throw new Error(JSON.stringify(bad));
}

// يشتغل مرة وحدة: يركب المؤقت ويجرب المفتاح
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("every5").timeBased().everyMinutes(5).create();
  Logger.log("المؤقت شغال كل 5 دقايق. مهام الموظفين: " + fire_("m") + " | غسان 1: " + fire_("g") + " | أساسي: " + fire_("a"));
}
