/*
 * 雀巢会员俱乐部 每日签到（QuantumultX）
 * 仓库: https://github.com/skysnow10/qx-xiugai
 * 路径: checkin/nestle.js
 *
 * ===== QX 配置（三块都要加）=====
 * [rewrite_local]（已并入 checkin/capture.conf，用 rewrite_remote 引用即可）
 * ^https:\/\/crm\.nestlechinese\.com\/openapi\/ url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/nestle.js
 *
 * [task_local]
 * 20 8 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/nestle.js, tag=雀巢签到, enabled=true
 *
 * [MITM]
 * hostname = crm.nestlechinese.com
 *
 * ===== 说明 =====
 * 原青龙脚本（作者 sm）靠 wx_server 拿 code，再走 /openapi/identityservice/connect/token 换 access_token。
 * 雀巢 openapi 的鉴权就是 Authorization: Bearer <JWT>，QX 抓包从 $request.headers 直接取，登录链路不需要。
 * token 是 JWT，自带 exp：抓包时会解码出来算剩余有效期，任务运行时先看还剩多久，
 * 快过期就不发签到请求，直接提醒重新抓一次（雀巢没有 refresh_token，换了也没法续）。
 *
 * 用法：QX 开着 MITM，打开雀巢会员俱乐部小程序进会员页（会请求 GetUserInfo 等接口），token 就到手了。
 * 多账号：QX 只存当前抓到的这一个，换号要切小程序账号再进一次。
 */

var PREFS_AUTH = "nestle_auth_info";
var DEBUG = true;

var API_BASE = "https://crm.nestlechinese.com/openapi/";
var EP_USER = "member/api/User/GetUserInfo";
var EP_BALANCE = "pointsservice/api/Points/getuserbalance";
var EP_SIGN_LIST = "activityservice/api/sign2025/getlist";
var EP_SIGN = "activityservice/api/sign2025/sign";

/* token 剩余不到这个时间就不敢签到了（雀巢 token 偏短命，留足余量） */
var MIN_LEFT_MS = 30 * 60 * 1000;

var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) MicroMessenger/3.9.12 MiniProgramEnv/Windows WindowsWechat/WMPF";

function log(msg) {
  if (DEBUG) {
    console.log("[NS] " + msg);
  }
}

function getHeader(headers, name) {
  if (!headers) {
    return "";
  }
  var keys = Object.keys(headers);
  var target = String(name).toLowerCase();
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === target) {
      return String(headers[keys[i]] || "");
    }
  }
  return "";
}

// 脱敏：只留尾 4 位 + 长度，不露前缀
function mask(value) {
  value = String(value === undefined || value === null ? "" : value);
  if (!value) {
    return "无";
  }
  if (value.length <= 8) {
    return "***（" + value.length + " 位）";
  }
  return "***" + value.slice(-4) + "（" + value.length + " 位）";
}

// 手机号脱敏：保留前 3 后 4
function maskPhone(value) {
  var s = String(value === undefined || value === null ? "" : value).replace(/\s/g, "");
  if (!s) {
    return "无";
  }
  if (s.length <= 7) {
    return "***（" + s.length + " 位）";
  }
  return s.slice(0, 3) + "****" + s.slice(-4);
}

// 脱敏：响应体只报长度 / 字段名 / 业务码，绝不打印字段值
// 雀巢结构：{errcode, errmsg, data:{...}}，只展开到 data 这一层的字段名
function safeBodySummary(text) {
  var s = String(text || "");
  try {
    var j = JSON.parse(s);
    if (j && typeof j === "object") {
      var parts = ["长度 " + s.length, "字段 " + Object.keys(j).slice(0, 8).join(",")];
      if (j.errcode !== undefined) parts.push("errcode=" + j.errcode);
      var m = j.errmsg || j.msg || j.message || "";
      if (m) parts.push("errmsg=" + String(m).slice(0, 60));
      var d = j.data;
      if (d && typeof d === "object") {
        parts.push("内层字段 " + Object.keys(d).slice(0, 10).join(","));
      }
      return parts.join(" | ");
    }
  } catch (e) {}
  return "长度 " + s.length + "（非JSON）";
}

/* QX 里没有 Buffer，JWT payload 只能自己解 base64url；只取 exp，不碰其它字段 */
function b64urlDecode(str) {
  var s = String(str || "").replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) {
    s += "=";
  }
  var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var out = "";
  var buf = 0;
  var bits = 0;
  for (var i = 0; i < s.length; i++) {
    var c = s.charAt(i);
    if (c === "=") {
      break;
    }
    var idx = chars.indexOf(c);
    if (idx < 0) {
      continue;
    }
    buf = (buf << 6) | idx;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((buf >> bits) & 0xFF);
    }
  }
  return out;
}

/* 返回毫秒时间戳，取不到返回 0 */
function jwtExpMs(token) {
  var t = String(token || "").replace(/^Bearer\s+/i, "");
  var parts = t.split(".");
  if (parts.length < 2) {
    return 0;
  }
  var payload = "";
  try {
    payload = b64urlDecode(parts[1]);
  } catch (e) {
    return 0;
  }
  var m = payload.match(/"exp"\s*:\s*(\d+)/);
  return m ? Number(m[1]) * 1000 : 0;
}

function pad(n) {
  return n < 10 ? "0" + n : "" + n;
}

function fmtTime(ms) {
  var d = new Date(ms);
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
}

function fmtLeft(ms) {
  if (ms <= 0) {
    return "已过期";
  }
  var hours = Math.floor(ms / 3600000);
  if (hours >= 24) {
    return Math.floor(hours / 24) + " 天 " + (hours % 24) + " 小时";
  }
  return hours + " 小时 " + Math.floor((ms % 3600000) / 60000) + " 分";
}

function todayStr() {
  var d = new Date();
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
}

function monthFirstDay() {
  var d = new Date();
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-01";
}

function readAuth() {
  var raw = $prefs.valueForKey(PREFS_AUTH);
  var auth = null;
  if (raw) {
    try {
      auth = JSON.parse(raw);
    } catch (e) {}
  }
  return auth || {};
}

function saveAuth(auth) {
  $prefs.setValueForKey(JSON.stringify(auth), PREFS_AUTH);
}

function clearAuth() {
  $prefs.removeValueForKey(PREFS_AUTH);
}

function buildHeaders(auth, withBody) {
  var h = {
    "User-Agent": auth.ua || UA,
    "Accept": "application/json, text/plain, */*",
    "Authorization": auth.authorization || "",
    "displayVersion": auth.displayVersion || "0"
  };
  if (withBody) {
    h["Content-Type"] = "application/json";
  }
  return h;
}

function call(auth, method, path, data) {
  var opt = { url: API_BASE + path, method: method, headers: buildHeaders(auth, method !== "GET") };
  if (method === "GET") {
    var q = data && Object.keys(data).length ? "?" + Object.keys(data).map(function (k) {
      return k + "=" + encodeURIComponent(data[k]);
    }).join("&") : "";
    opt.url = API_BASE + path + q;
  } else {
    opt.body = JSON.stringify(data || {});
  }
  log("→ " + method + " " + path);
  return $task.fetch(opt).then(function (resp) {
    var text = resp && resp.body ? String(resp.body) : "";
    var st = resp ? (typeof resp.statusCode !== "undefined" ? resp.statusCode : resp.status) : "无状态";
    log("← " + st + " " + safeBodySummary(text));
    var json = null;
    try {
      json = JSON.parse(text);
    } catch (e) {}
    return { status: st, json: json, text: text };
  }, function (err) {
    log("✗ 请求失败：" + (err && err.error ? err.error : "") + " " + path);
    return { status: 0, json: null, text: "" };
  });
}

function isAuthFail(r) {
  if (r.status === 401 || r.status === 403) {
    return true;
  }
  var j = r.json || {};
  var code = Number(j.errcode);
  if (code === 401 || code === 403) {
    return true;
  }
  var msg = String(j.errmsg || j.msg || j.message || "");
  return /token|登录|授权|过期|失效|未登录/i.test(msg);
}

function finish(title, body) {
  log("结束：" + title + " | " + body);
  $notify("雀巢签到", title, body);
  $done();
}

/* ==================== 业务 ==================== */
function queryUser(auth) {
  return call(auth, "GET", EP_USER, null).then(function (r) {
    if (Number((r.json || {}).errcode) === 200) {
      var u = (r.json || {}).data || {};
      return {
        ok: true,
        name: u.nickname || u.nickName || u.name || u.user_name || "-",
        mobile: u.mobile || u.phone || u.tel || "",
        level: u.level_name || u.member_level_name || u.grade_name || u.memberLevelName || "-"
      };
    }
    return { ok: false, auth: isAuthFail(r), msg: safeBodySummary(r.text) };
  });
}

function queryBalance(auth) {
  return call(auth, "POST", EP_BALANCE, {}).then(function (r) {
    if (Number((r.json || {}).errcode) === 200) {
      var d = (r.json || {}).data || {};
      var v = d.balance;
      if (v === undefined) v = d.points;
      if (v === undefined) v = d.point;
      if (v === undefined) v = d.available_points;
      if (v === undefined) v = d.total_points;
      return { ok: true, value: (v === undefined || v === null ? "" : v) };
    }
    return { ok: false, auth: isAuthFail(r) };
  });
}

function querySignList(auth) {
  return call(auth, "POST", EP_SIGN_LIST, {
    rule_id: 1,
    time: monthFirstDay(),
    goods_rule_id: 1
  }).then(function (r) {
    if (Number((r.json || {}).errcode) !== 200) {
      return { ok: false, auth: isAuthFail(r) };
    }
    var d = (r.json || {}).data || {};
    var list = d.list || [];
    var today = todayStr();
    var signedToday = false;
    for (var i = 0; i < list.length; i++) {
      var t = String((list[i] && list[i].sign_time) || "").replace(/T/g, " ");
      if (t.slice(0, 10) === today) {
        signedToday = true;
      }
    }
    return { ok: true, days: list.length, signedToday: signedToday };
  });
}

function doSign(auth) {
  return call(auth, "POST", EP_SIGN, { rule_id: 1, goods_rule_id: 1 }).then(function (r) {
    if (Number((r.json || {}).errcode) === 200) {
      var d = (r.json || {}).data || {};
      var got = d.sign_points;
      if (got === undefined) got = d.points;
      if (got === undefined) got = d.point;
      return {
        kind: "ok",
        msg: "签到成功" + (got === undefined || got === null ? "" : "，+" + got + " 巢币") +
          (d.sign_day === undefined ? "" : "，连续 " + d.sign_day + " 天")
      };
    }
    var msg = String((r.json || {}).errmsg || (r.json || {}).msg || "");
    if (/已签|重复|already/i.test(msg)) {
      return { kind: "signed", msg: msg || "今日已签到" };
    }
    if (isAuthFail(r)) {
      return { kind: "auth", msg: msg || "token 已失效" };
    }
    return { kind: "fail", msg: msg || ("HTTP " + r.status + " " + safeBodySummary(r.text)) };
  });
}

/* ==================== 定时任务 ==================== */
function runTask() {
  var auth = readAuth();
  if (!auth || !auth.authorization) {
    finish("没有凭证", "先打开雀巢会员俱乐部小程序进会员页，让 QX 抓一次 Bearer token");
    return;
  }

  var exp = Number(auth.exp || 0) || jwtExpMs(auth.authorization);
  var left = exp ? exp - Date.now() : 0;
  log("使用凭证 token=" + mask(auth.authorization) +
    (exp ? "｜过期 " + fmtTime(exp) + "（还剩 " + fmtLeft(left) + "）" : "｜未取到有效期"));
  if (exp && left <= MIN_LEFT_MS) {
    clearAuth();
    finish("凭证已过期", "雀巢 token 只剩 " + fmtLeft(left) + "，已清掉凭证。重开小程序进会员页重抓一次");
    return;
  }

  var ctx = { name: "-" };
  queryUser(auth).then(function (u) {
    if (!u.ok) {
      if (u.auth) {
        clearAuth();
        finish("token 已失效", "重开雀巢小程序进会员页重抓｜" + u.msg);
        return;
      }
      finish("会员信息查询失败", u.msg);
      return;
    }
    ctx.name = u.name;
    log("会员：" + u.name + " ｜ 手机：" + maskPhone(u.mobile) + " ｜ 等级：" + u.level);
    return queryBalance(auth).then(function (b) {
      var before = b.ok ? b.value : "";
      log("签到前巢币：" + (before === "" ? "未知" : before));
      return querySignList(auth).then(function (s) {
        if (!s.ok) {
          if (s.auth) {
            clearAuth();
            finish("token 已失效", "重开雀巢小程序进会员页重抓");
            return;
          }
          finish("签到信息查询失败", "会员：" + ctx.name);
          return;
        }
        log("本月已签 " + s.days + " 天，今日" + (s.signedToday ? "已签" : "未签"));
        if (s.signedToday) {
          finish("今日已签到", "会员：" + ctx.name + "｜本月已签 " + s.days + " 天" +
            (before === "" ? "" : "｜当前巢币 " + before));
          return;
        }
        return doSign(auth).then(function (c) {
          log("签到结果：" + c.msg);
          if (c.kind === "auth") {
            clearAuth();
            finish("token 已失效", "重开雀巢小程序进会员页重抓｜" + c.msg);
            return;
          }
          var title = c.kind === "ok" ? "签到成功" : (c.kind === "signed" ? "今日已签到" : "签到失败");
          return queryBalance(auth).then(function (b2) {
            var after = b2.ok ? b2.value : "";
            var tail = "";
            if (after !== "") {
              tail = before === "" ? "｜当前巢币 " + after : "｜巢币 " + before + " → " + after;
            }
            saveAuth(auth);
            finish(title, "会员：" + ctx.name + "｜" + c.msg + tail);
          });
        });
      });
    });
  });
}

/* ==================== 抓包模式 ==================== */
function capture() {
  var headers = $request.headers || {};
  var url = String($request.url || "");
  var bare = url.replace(/\?.*$/, "");

  var authorization = getHeader(headers, "authorization");
  if (!authorization) {
    log("这次请求没带 Authorization，跳过：" + bare);
    $done({});
    return;
  }

  var prev = readAuth();
  var exp = jwtExpMs(authorization);
  var auth = {
    authorization: authorization,
    exp: exp,
    displayVersion: getHeader(headers, "displayversion") || prev.displayVersion || "0",
    ua: getHeader(headers, "user-agent") || prev.ua || "",
    updateTime: Date.now()
  };
  saveAuth(auth);

  var changed = authorization !== prev.authorization;
  var left = exp ? exp - Date.now() : 0;
  log("已保存凭证 token=" + mask(authorization) +
    (exp ? "｜过期 " + fmtTime(exp) + "（还剩 " + fmtLeft(left) + "）" : "｜未取到有效期"));
  if (changed) {
    $notify("雀巢", "✅ 凭证已保存",
      exp ? "有效期到 " + fmtTime(exp) + "（" + fmtLeft(left) + "）" : "定时任务可以自动签到了");
  }
  $done({});
}

/* ==================== 入口 ==================== */
if (typeof $request !== "undefined") {
  capture();
} else if (typeof $task !== "undefined" && typeof $task.fetch === "function") {
  runTask();
} else {
  log("当前环境不是 QuantumultX，脚本没做事");
  $done();
}
