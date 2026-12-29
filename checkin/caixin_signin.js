/**
 * 财新 App 每日签到（Quantumult X）
 * 抓包来源：2026-12-29 HAR（quantumult-x-2026-12-29-090707）
 *
 * 签到链路（都是 POST https://gateway.caixin.com，Cookie 鉴权，不看 authentication 头）：
 *   1. /api/signin/markRecord/findMarkRecordListForCookie  查日历，todayMarkRecord 0/1
 *   2. /api/signin/markRecord/markRecordForCookie         真正签到，空 body，data = 本次积分
 *   3. /api/integral/userIntegral/getUserIntegral         查积分，body {"uid":"..."}
 *
 * 两段用法：
 *   - http-request 阶段：钩 gateway.caixin.com 的 /api/signin/markRecord/ 请求头，
 *     把 USER_LOGIN_CODE / UID / 整条 Cookie 存进 $prefs，凭证变化才通知一次。
 *   - 定时任务阶段：读凭证 → 查日历 → 未签就签 → 回查连续天数与积分 → 通知。
 */

var CRED_KEY = "cx_signin_cred";
var TAG = "[CX-SIGN] ";
var API = "https://gateway.caixin.com";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CaixinV5/8.6.0 deviceType/1";
var DAY = 86400000;

function log(s) {
  console.log(TAG + s);
}

function maskPhone(p) {
  p = String(p || "");
  if (p.length === 11) return p.slice(0, 3) + "****" + p.slice(7);
  if (p.length > 3) return p.slice(0, 3) + "***";
  return "未知";
}

// 通知里显示的账号：手机号中间四位打码
function who(cred) {
  if (cred && cred.user) return maskPhone(cred.user);
  return "UID " + ((cred && cred.uid) || "?");
}

function safeDecode(s) {
  try {
    return decodeURIComponent(String(s || ""));
  } catch (e) {
    return String(s || "");
  }
}

function parseCookie(str) {
  var out = {};
  var parts = String(str || "").split("; ");
  for (var i = 0; i < parts.length; i++) {
    var idx = parts[i].indexOf("=");
    if (idx <= 0) continue;
    out[parts[i].slice(0, idx)] = parts[i].slice(idx + 1);
  }
  return out;
}

function pad2(n) {
  return n < 10 ? "0" + n : "" + n;
}

// "20261229"
function fmtDay(d) {
  return "" + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
}

// "2026-12-29"
function fmtDayStr(d) {
  return "" + d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
}

function notify(title, sub, body) {
  $notify("财新签到 · " + title, sub || "", body || "");
}

function loadCred() {
  var raw = $prefs.valueForKey(CRED_KEY);
  if (!raw) return null;
  try {
    var c = JSON.parse(raw);
    if (!c || !c.cookie || !c.uid || !c.code) return null;
    return c;
  } catch (e) {
    return null;
  }
}

function api(cred, path, bodyObj, ok, fail) {
  var headers = {
    "Cookie": cred.cookie,
    "Origin": "https://points.caixin.com",
    "Referer": "https://points.caixin.com/",
    "Accept": "*/*",
    "User-Agent": UA
  };
  var body = "";
  if (bodyObj) {
    headers["Content-Type"] = "application/json;charset=UTF-8";
    body = JSON.stringify(bodyObj);
  }
  log("POST " + path);
  $task.fetch({
    url: API + path,
    method: "POST",
    headers: headers,
    body: body
  }).then(function (resp) {
    var j = null;
    try {
      j = JSON.parse(resp.body);
    } catch (e) {
      j = null;
    }
    if (!j) {
      fail("返回不是 JSON（HTTP " + resp.statusCode + "）：" + String(resp.body || "").slice(0, 80));
      return;
    }
    ok(j);
  }, function (e) {
    fail("请求失败：" + String((e && e.error) || e));
  });
}

// 从日历里数到今天的连续签到天数
function calcStreak(list, todayStr) {
  var map = {};
  for (var i = 0; i < list.length; i++) {
    var it = list[i] || {};
    if (it.dayTimeStr) map[String(it.dayTimeStr)] = Number(it.isMarkRecord) === 1;
  }
  var n = 0;
  var d = new Date(todayStr.replace(/-/g, "/") + " 12:00:00");
  while (map[fmtDayStr(d)] === true) {
    n++;
    d = new Date(d.getTime() - DAY);
  }
  return n;
}

function listBody() {
  var now = new Date();
  return {
    markDayTimeStart: fmtDay(new Date(now.getTime() - 35 * DAY)),
    markDayTimeEnd: fmtDay(new Date(now.getTime() + 7 * DAY))
  };
}

function fetchList(cred, cb, fail) {
  api(cred, "/api/signin/markRecord/findMarkRecordListForCookie", listBody(), function (j) {
    if (Number(j.code) !== 0 || !j.data) {
      fail("查日历失败：" + (j.msg || j.code));
      return;
    }
    var data = j.data;
    var list = data.userMarkRecordBoList || [];
    cb({
      todayMark: Number(data.todayMarkRecord) === 1,
      today: data.today || fmtDayStr(new Date()),
      list: list
    });
  }, fail);
}

function fetchIntegral(cred, cb) {
  api(cred, "/api/integral/userIntegral/getUserIntegral", { uid: String(cred.uid) }, function (j) {
    var v = null;
    if (Number(j.code) === 0 && j.data && j.data.length) v = j.data[0].validIntegral;
    cb(v);
  }, function () {
    cb(null);
  });
}

function main() {
  var cred = loadCred();
  if (!cred) {
    notify("未捕获凭证", "请打开财新App → 我的 → 积分/签到页停留一下", "QX 抓到一次 gateway 请求后会自动保存");
    log("no cred, exit");
    return $done();
  }
  log("start uid=" + cred.uid + " code=***" + String(cred.code).slice(-6));

  fetchList(cred, function (state) {
    var streak = calcStreak(state.list, state.today);
    if (state.todayMark) {
      log("already signed, streak=" + streak);
      fetchIntegral(cred, function (v) {
        notify("今日已签", who(cred) + " · 连续第 " + streak + " 天", v === null ? "积分查询失败" : "当前共 " + v + " 积分");
      });
      return;
    }
    api(cred, "/api/signin/markRecord/markRecordForCookie", null, function (j) {
      if (Number(j.code) !== 0) {
        var msg = j.msg || String(j.code);
        log("sign fail: " + msg);
        notify("签到失败", who(cred) + " · " + msg, "若提示请登录，打开一次 App 积分页刷新凭证");
        return;
      }
      var gain = Number(j.data) || 0;
      log("sign ok, gain=" + gain);
      // 回查一次日历拿真实连续天数
      fetchList(cred, function (s2) {
        var k = calcStreak(s2.list, s2.today);
        fetchIntegral(cred, function (v) {
          notify(
            "签到成功 +" + gain + " 积分",
            who(cred) + " · 连续第 " + k + " 天",
            v === null ? "积分查询失败" : "当前共 " + v + " 积分"
          );
        });
      }, function (e) {
        notify("签到成功 +" + gain + " 积分", who(cred) + " · 连续天数查询失败", e);
      });
    }, function (e) {
      log("sign error: " + e);
      notify("签到请求失败", who(cred) + " · " + e, "凭证可能已失效，重开一次 App 积分页即可刷新");
    });
  }, function (e) {
    log("list error: " + e);
    notify("查签到状态失败", who(cred) + " · " + e, "凭证可能已失效，重开一次 App 积分页即可刷新");
  });
}

function capture() {
  var h = $request.headers || {};
  var cookie = h.Cookie || h.cookie || "";
  if (!cookie) {
    log("no cookie, pass through");
    return $done({});
  }
  var c = parseCookie(cookie);
  if (!c.UID || !c.USER_LOGIN_CODE) {
    log("cookie without uid/code, pass through");
    return $done({});
  }
  var cred = {
    uid: c.UID,
    code: c.USER_LOGIN_CODE,
    cookie: cookie,
    user: c.SA_USER_USER_NAME || "",
    nick: safeDecode(c.SA_USER_NICK_NAME),
    appinfo: c.appinfo || "",
    ts: Math.floor(new Date().getTime() / 1000)
  };
  var old = loadCred();
  var changed = true;
  if (old && old.uid === cred.uid && old.code === cred.code) changed = false;
  $prefs.setValueForKey(JSON.stringify(cred), CRED_KEY);
  if (changed) {
    log("cred saved uid=" + cred.uid);
    notify("已捕获签到凭证", "账号 " + maskPhone(cred.user) + "（UID " + cred.uid + "）", "以后由定时任务自动签到");
  } else {
    log("cred unchanged, refreshed cookie only");
  }
  $done({});
}

if (typeof $request !== "undefined") {
  capture();
} else {
  main();
}
