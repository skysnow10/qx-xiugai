/*
 * 蜜雪冰城 请求轨迹（临时诊断脚本，只看不改）
 * 仓库: https://github.com/skysnow10/qx-xiugai
 * 路径: checkin/mxbc_trace.js
 *
 * 用法：临时把 [rewrite_local] 那条指向本文件，看完日志再换回 mixue.js
 *   ^https:\/\/mxsa\.mxbc\.net\/ url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/mxbc_trace.js
 * task_local 不用动，继续用 mixue.js。
 *
 * 输出：
 *   [TRACE] 方法 路径?参数            —— 每个请求一行
 *   [TRACE]   H 头名: 值              —— 只对含 sign/task/activity/point/magic 的路径打印全部头
 *   [TRACE]   B 请求体                —— 同上，打印完整请求体
 */

var PREFS_TOKEN = "mxbc_auth_info";
var KEYWORDS = ["sign", "task", "activity", "point", "magic", "coin", "reward", "check"];

function log(msg) {
  console.log("[TRACE] " + msg);
}

function pickHeader(headers, name) {
  var keys = Object.keys(headers || {});
  var target = name.toLowerCase();
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === target) {
      return String(headers[keys[i]] || "");
    }
  }
  return "";
}

function capture() {
  var url = $request.url || "";
  var method = $request.method || "GET";
  var headers = $request.headers || {};
  var rest = url.replace(/^https?:\/\/[^\/]+/, "");
  var parts = rest.split("?");
  var path = parts[0];
  var query = parts.length > 1 ? parts[1] : "";
  var low = path.toLowerCase();

  log(method + " " + path + (query ? "?" + query : ""));

  var hit = false;
  for (var i = 0; i < KEYWORDS.length; i++) {
    if (low.indexOf(KEYWORDS[i]) >= 0) {
      hit = true;
      break;
    }
  }
  if (hit) {
    var keys = Object.keys(headers);
    log("  ── 这个路径命中关键词，下面是全部请求头 ──");
    for (var k = 0; k < keys.length; k++) {
      log("  H " + keys[k] + ": " + headers[keys[k]]);
    }
    var body = "";
    try {
      body = typeof $request.body === "undefined" ? "" : String($request.body || "");
    } catch (e) {
      body = "<读不到>";
    }
    log("  B " + (body ? body : "<空>"));
  }

  var token = pickHeader(headers, "access-token");
  if (token) {
    var old = $prefs.valueForKey(PREFS_TOKEN);
    var oldToken = "";
    if (old) {
      try {
        oldToken = JSON.parse(old).token || "";
      } catch (e) {}
    }
    if (token !== oldToken) {
      $prefs.setValueForKey(JSON.stringify({
        token: token,
        ua: "",
        updateTime: Date.now()
      }), PREFS_TOKEN);
      log("  顺手更新了凭证 token长度=" + token.length);
    }
  }
  $done({});
}

if (typeof $request !== "undefined") {
  capture();
} else {
  log("这是抓包脚本，只能在重写里用");
  $done();
}
