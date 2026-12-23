/*
 * 网鱼电竞 · 每日签到（QuantumultX 脚本）
 * 抓包来源：2026-12-23 HAR（微信小程序 wx8f16a17a2e75284b / x-version 4.0.1）
 *
 * 两种运行方式共用本文件：
 *   1) rewrite（script-request-header）抓凭证：命中 vip-gateway.wywk.cn，从请求头取 X-Auth 存 $prefs
 *      —— 只有 token 变化才通知，平时静默
 *   2) task（定时任务）签到：查状态 -> 未签则签 -> 汇总积分，一次通知
 *
 * 接口（全部 GET，鉴权只靠 X-Auth；实测去掉 X-MA-UID / device-info 也能用）：
 *   状态：/operate-growth-web/api/checkInActivity/checkInActivity   data.todayCheckIn / continuousDay
 *   签到：/operate-growth-web/api/checkInActivity/userCheckIn        data.timePoint(本次积分) / continuousDay
 *   信息：/operate-growth-web/api/checkInActivity/indexUserInfo      data.userInfoVO.timePoint(总积分) / memberLevel
 *
 * X-Auth 有效期 30 天（JWT exp - iat = 2592000s），过期前打开一次小程序即自动续上
 * 日志前缀：[WY]
 */

var KEY_TOKEN = "wangyu_xauth";
var BASE = "https://vip-gateway.wywk.cn/operate-growth-web/api/checkInActivity/";
var VER = "4.0.1";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.61(0x18003d39) NetType/WIFI Language/zh_CN";

/* ---------- 工具 ---------- */

function b64decode(str) {
  var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var s = String(str).replace(/[-_]/g, function (c) { return c === "-" ? "+" : "/"; }).replace(/[^A-Za-z0-9+/]/g, "");
  var out = "";
  var i = 0;
  var c1 = 0, c2 = 0, c3 = 0, c4 = 0;
  while (i < s.length) {
    c1 = chars.indexOf(s.charAt(i++));
    c2 = chars.indexOf(s.charAt(i++));
    c3 = chars.indexOf(s.charAt(i++));
    c4 = chars.indexOf(s.charAt(i++));
    out += String.fromCharCode((c1 << 2) | (c2 >> 4));
    if (c3 !== -1 && c3 !== 64) { out += String.fromCharCode(((c2 & 15) << 4) | (c3 >> 2)); }
    if (c4 !== -1 && c4 !== 64) { out += String.fromCharCode(((c3 & 3) << 6) | c4); }
  }
  return out;
}

function utf8decode(str) {
  try {
    return decodeURIComponent(escape(str));
  } catch (e) {
    return str;
  }
}

function tokenExpDays(token) {
  try {
    var parts = String(token).split(".");
    if (parts.length < 2) { return ""; }
    var payload = JSON.parse(utf8decode(b64decode(parts[1])));
    if (!payload || !payload.exp) { return ""; }
    var left = Math.round((payload.exp * 1000 - new Date().getTime()) / 86400000);
    return left > 0 ? "剩 " + left + " 天" : "已过期";
  } catch (e) {
    return "";
  }
}

function headers(token) {
  return {
    "X-Auth": token,
    "x-version": VER,
    "client-source": "MA_WECHAT",
    "User-Agent": UA,
    "Accept": "application/json, text/plain, */*"
  };
}

function getJSON(path, token, cb) {
  $task.fetch({
    url: BASE + path,
    method: "GET",
    headers: headers(token)
  }).then(function (resp) {
    var obj = null;
    try {
      obj = JSON.parse(resp.body);
    } catch (e) {
      return cb("响应不是 JSON：" + String(resp.body).slice(0, 120));
    }
    cb(null, obj, resp.statusCode);
  }, function (err) {
    cb((err && (err.error || err.message)) || "网络请求失败");
  });
}

function notify(title, sub, body) {
  $notify("网鱼电竞", title, body || sub || "");
  console.log("[WY] " + title + " | " + (body || sub || ""));
}

/* ---------- 模式一：抓 X-Auth ---------- */

function capture() {
  var h = $request.headers || {};
  var token = h["X-Auth"] || h["x-auth"] || "";
  if (!token) {
    $done({});
    return;
  }
  var old = $prefs.valueForKey(KEY_TOKEN);
  if (old === token) {
    $done({});
    return;
  }
  $prefs.setValueForKey(token, KEY_TOKEN);
  var exp = tokenExpDays(token);
  notify("已更新登录凭证", "", exp ? "X-Auth " + exp : "X-Auth 已保存");
  $done({});
}

/* ---------- 模式二：定时签到 ---------- */

function finish(title, body) {
  notify(title, "", body);
  $done();
}

function runTask() {
  var token = $prefs.valueForKey(KEY_TOKEN);
  if (!token) {
    finish("缺少登录凭证", "先打开一次「网鱼电竞」小程序并进入签到页，脚本会自动抓取 X-Auth");
    return;
  }
  var exp = tokenExpDays(token);
  if (exp === "已过期") {
    finish("登录凭证已过期", "打开一次「网鱼电竞」小程序即可自动续上");
    return;
  }

  getJSON("indexUserInfo", token, function (err1, info) {
    var u = (info && info.data && info.data.userInfoVO) || {};
    var nick = u.nickName || "网鱼会员";
    var level = u.memberLevel || "";
    var total = u.timePoint;

    getJSON("checkInActivity", token, function (err2, st) {
      if (err2 || !st || st.code !== 0) {
        finish("查询签到状态失败", err2 || ((st && st.msg) ? st.msg : "code=" + (st && st.code)));
        return;
      }
      var d = st.data || {};
      var conti = d.continuousDay || d.accumulatedCheckInDay || 0;
      var tail = (total !== undefined ? " · 总积分 " + total : "") + (level ? " · " + level : "");

      if (d.todayCheckIn) {
        notify(nick + " 今天已签过", "", "连签 " + conti + " 天" + tail + " · " + exp);
        $done();
        return;
      }

      getJSON("userCheckIn", token, function (err3, r) {
        if (err3) {
          finish("签到请求失败", err3);
          return;
        }
        if (!r || r.code !== 0) {
          finish("签到失败", (r && r.msg) ? r.msg : "code=" + (r && r.code));
          return;
        }
        var rd = r.data || {};
        var gain = rd.timePoint !== undefined ? rd.timePoint : "?";
        var days = rd.continuousDay || conti;
        notify("签到成功 +" + gain + " 积分", "", "连签 " + days + " 天" + tail + " · " + exp);
        $done();
      });
    });
  });
}

/* ---------- 入口 ---------- */

if (typeof $request !== "undefined") {
  capture();
} else {
  runTask();
}
