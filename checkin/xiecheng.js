/*
 * 携程会员 每日签到（QuantumultX）
 * 仓库: https://github.com/skysnow10/qx-xiugai
 * 路径: checkin/xiecheng.js
 *
 * ===== QX 配置 =====
 * [rewrite_local]（或用 checkin/xiecheng.conf 挂 rewrite_remote）
 * ^https:\/\/m\.ctrip\.com\/ url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/xiecheng.js
 * ^https:\/\/m\.ctrip\.com\/ url script-request-body https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/xiecheng.js
 *
 * [task_local]
 * 24 7,19 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/xiecheng.js, tag=携程会员签到, enabled=true
 *
 * [MITM]
 * hostname = m.ctrip.com
 *
 * ===== 为什么这么改 =====
 * 原青龙脚本靠 wx_server 用 openid 换 code，再走 passport 三步登录（wechatLogin→authenticate
 * →thirdPartyLogin）换 cticket。手机上没有 wx_server，这里改成抓包复用：
 *  - 抓 cticket / DUID / _udl / GUID 这条 Cookie
 *  - 抓到真机 signToday 请求时，把它的完整请求头 + body（含 openId）存成「签到模板」
 * 因为原作者发现 Cookie 直连签到可能被携程运行态校验（404002）拦，模板里有 n-payload-source /
 * cSign 这类真机私有签名，成功率明显更高。模板用不了就自动退回 Cookie 直连。
 */

var PREFS_AUTH = "xchy_auth_info";
var DEBUG = true;

var API_BASE = "https://m.ctrip.com";
var EP_STATUS = "/restapi/soa2/13012/getSignTodayInfoProxy";
var EP_SIGN = "/restapi/soa2/22769/signToday";

var MINI_APP_ID = "wx0e6ed4f51db9d078";
var PACKAGE_VERSION = "1055";
var CLIENT_ID = "09031101311473737701";
var UA_MP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) MicroMessenger/7.0.20.1781(0x6700143B) NetType/WIFI MiniProgramEnv/Windows WindowsWechat/WMPF";

function log(msg) {
  if (DEBUG) {
    console.log("[XCHY] " + msg);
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

function mask(value) {
  value = String(value || "");
  if (!value) {
    return "";
  }
  if (value.length <= 8) {
    return "***（" + value.length + " 位）";
  }
  return "***" + value.slice(-4) + "（" + value.length + " 位）";
}

function short(v, max) {
  max = max || 300;
  if (v === undefined || v === null) {
    return "";
  }
  var t = typeof v === "string" ? v : JSON.stringify(v);
  return t.length > max ? t.substring(0, max) + "..." : t;
}

// 脱敏：响应体只报长度 / 字段名 / 业务码，绝不打印字段值
// 携程是两层结构（外层 ResponseStatus + responseJson 字符串化 JSON），两层都只打字段名
function safeBodySummary(text) {
  var s = String(text || "");
  try {
    var j = JSON.parse(s);
    if (j && typeof j === "object") {
      var parts = ["长度 " + s.length, "字段 " + Object.keys(j).slice(0, 8).join(",")];
      var rs = j.ResponseStatus || j.responseStatus || {};
      var ack = rs.Ack || rs.ack || "";
      if (ack) parts.push("Ack=" + ack);
      var c = (j.code !== undefined ? j.code : (j.errorCode !== undefined ? j.errorCode : j.errcode));
      if (c !== undefined) parts.push("code=" + c);
      var m = j.message || j.Message || "";
      if (m) parts.push("message=" + String(m).slice(0, 60));
      var inner = j.responseJson;
      if (typeof inner === "string") {
        try { inner = JSON.parse(inner); } catch (e) { inner = null; }
      }
      if (inner && typeof inner === "object") {
        parts.push("内层字段 " + Object.keys(inner).slice(0, 10).join(","));
      }
      return parts.join(" | ");
    }
  } catch (e) {}
  return "长度 " + s.length + "（非JSON）";
}

function parseJsonMaybe(text) {
  if (!text || typeof text !== "string") {
    return text;
  }
  var s = String(text).trim();
  if (!s || (s.charAt(0) !== "{" && s.charAt(0) !== "[")) {
    return text;
  }
  try {
    return JSON.parse(s);
  } catch (e) {
    return text;
  }
}

function okAck(data) {
  if (!data) {
    return false;
  }
  var rs = data.ResponseStatus || data.responseStatus || {};
  var ack = rs.Ack || rs.ack || "";
  return String(ack).toLowerCase() === "success";
}

function parseCookie(cookieText) {
  var out = {};
  var parts = String(cookieText || "").split(";");
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    var idx = p.indexOf("=");
    if (idx > 0) {
      var k = p.substring(0, idx).trim();
      var v = p.substring(idx + 1).trim();
      if (k) {
        out[k] = v;
      }
    }
  }
  return out;
}

function buildCookie(auth) {
  var c = auth.cookie || {};
  if (!c.GUID) {
    c.GUID = CLIENT_ID;
  }
  var list = [];
  var order = ["cticket", "DUID", "_udl", "GUID", "_bfa", "MKT_CKID", "CT_View_Code"];
  for (var i = 0; i < order.length; i++) {
    var k = order[i];
    if (c[k]) {
      list.push(k + "=" + c[k]);
    }
  }
  var keys = Object.keys(c);
  for (var j = 0; j < keys.length; j++) {
    if (order.indexOf(keys[j]) < 0 && c[keys[j]]) {
      list.push(keys[j] + "=" + c[keys[j]]);
    }
  }
  return list.join("; ") + ";";
}

/* 过滤掉不该由脚本设置的传输层头 */
function cleanHeaders(headers) {
  var drop = { host: 1, "content-length": 1, connection: 1, "accept-encoding": 1, cookie: 1, "transfer-encoding": 1 };
  var out = {};
  if (!headers) {
    return out;
  }
  var keys = Object.keys(headers);
  for (var i = 0; i < keys.length; i++) {
    var lk = keys[i].toLowerCase();
    if (!drop[lk]) {
      out[keys[i]] = headers[keys[i]];
    }
  }
  return out;
}

function defaultHeaders(auth, withCookie) {
  var h = {
    "Content-Type": "application/json",
    "User-Agent": auth.ua || UA_MP,
    "Referer": "https://m.ctrip.com/",
    "Accept": "*/*",
    "Accept-Language": "zh-CN,zh;q=0.9"
  };
  var saved = auth.commonHeaders || {};
  var keys = Object.keys(saved);
  for (var i = 0; i < keys.length; i++) {
    var lk = keys[i].toLowerCase();
    if (!h[lk] && lk !== "referer" && lk !== "accept" && lk !== "content-type") {
      h[keys[i]] = saved[keys[i]];
    }
  }
  if (withCookie) {
    h["Cookie"] = buildCookie(auth);
  }
  return h;
}

function post(url, bodyText, headers) {
  var opt = { url: url, method: "POST", headers: headers, body: bodyText };
  return $task.fetch(opt).then(function (resp) {
    var text = resp && resp.body ? String(resp.body) : "";
    var st = resp ? (typeof resp.statusCode !== "undefined" ? resp.statusCode : resp.status) : "无状态";
    var json = parseJsonMaybe(text);
    return { status: st, json: json, text: text };
  }, function (err) {
    log("✗ 请求失败：" + (err && err.error ? err.error : "") + " " + url);
    return { status: 0, json: null, text: "" };
  });
}

/* ==================== 业务 ==================== */
function queryStatus(auth) {
  var url = API_BASE + EP_STATUS;
  log("→ POST " + EP_STATUS);
  return post(url, "{}", defaultHeaders(auth, true)).then(function (r) {
    log("← " + r.status + " " + safeBodySummary(r.text));
    if (r.status !== 200 || !okAck(r.json)) {
      return { ok: false, status: r.status, text: r.text };
    }
    var info = parseJsonMaybe(r.json.responseJson || "{}");
    if (typeof info !== "object" || !info) {
      info = {};
    }
    return {
      ok: true,
      signed: info.sign === true,
      point: typeof info.totalPoint !== "undefined" ? info.totalPoint : null
    };
  });
}

function judgeSign(r) {
  var d = typeof r.json === "object" && r.json ? r.json : {};
  var message = d.message || d.Message || "";
  var code = Number(d.code);
  if (r.status === 401 && (code === 11001 || String(d.code) === "11001")) {
    return { kind: "risk", msg: "运行态校验 401/11001 " + message };
  }
  if (code === 404002 || /未满足当前活动参与条件/.test(message)) {
    return { kind: "risk", msg: "运行态校验 404002 " + message };
  }
  if (okAck(d) && (code === 0 || /成功/.test(message))) {
    var points = Number(d.baseIntegratedPoint || 0) + Number(d.extraIntegratedPoint || 0);
    return { kind: "ok", msg: (message ? message : "签到成功") + (points ? "，积分+" + points : "") };
  }
  if (/已签到|已经签到|无法补签|重复/.test(message) || code === 400001) {
    return { kind: "signed", msg: message || "今日已签到" };
  }
  if (r.status === 403 || r.status === 401 || /token|登录|未授权|失效|过期|未登录|鉴权/i.test(r.text)) {
    return { kind: "auth", msg: "HTTP " + r.status + " " + (message || safeBodySummary(r.text)) };
  }
  return { kind: "fail", msg: "HTTP " + r.status + " " + (message || safeBodySummary(r.text)) };
}

/* 用真机模板重放（模板里带 n-payload-source / cSign 等运行态签名） */
function signByTemplate(auth) {
  var tpl = auth.signTemplate || {};
  var headers = cleanHeaders(tpl.headers);
  headers["Cookie"] = buildCookie(auth);
  var bodyText = tpl.body || JSON.stringify({ openId: auth.openId || "" });
  log("→ POST " + EP_SIGN + "（真机模板重放）");
  return post(API_BASE + EP_SIGN, bodyText, headers).then(function (r) {
    log("← " + r.status + " " + safeBodySummary(r.text));
    return judgeSign(r);
  });
}

/* Cookie 直连兜底（模板不存在或模板失败时） */
function signByCookie(auth) {
  log("→ POST " + EP_SIGN + "（Cookie 直连）");
  return post(API_BASE + EP_SIGN, JSON.stringify({ openId: auth.openId || "" }), defaultHeaders(auth, true)).then(function (r) {
    log("← " + r.status + " " + safeBodySummary(r.text));
    return judgeSign(r);
  });
}

function finish(title, body) {
  log("结束：" + title + " | " + body);
  $notify("携程会员签到", title, body);
  $done();
}

function runTask() {
  var raw = $prefs.valueForKey(PREFS_AUTH);
  var auth = null;
  if (raw) {
    try {
      auth = JSON.parse(raw);
    } catch (e) {}
  }
  if (!auth || !auth.cookie || !auth.cookie.cticket) {
    finish("没有凭证", "先打开携程小程序进会员/签到页，让 QX 抓一次");
    return;
  }
  log("使用凭证 cticket=" + mask(auth.cookie.cticket) + (auth.openId ? " openId=" + mask(auth.openId) : " 无openId"));

  queryStatus(auth).then(function (st) {
    if (st.ok && st.signed) {
      finish("今日已签到", st.point !== null ? "当前积分 " + st.point : "无需重复签到");
      return;
    }
    if (!st.ok) {
      log("状态查询未通过(" + st.status + ")，继续尝试签到");
    }

    function fallbackIfNeeded(primary) {
      return function (res) {
        if (res.kind === "ok") {
          finish("签到成功", res.msg);
          return;
        }
        if (res.kind === "signed") {
          finish("今日已签到", res.msg);
          return;
        }
        if (res.kind === "auth") {
          $prefs.removeValueForKey(PREFS_AUTH);
          finish("凭证已失效", "重开携程小程序会员页重抓｜" + res.msg);
          return;
        }
        if (primary === "template") {
          log("模板重放未成功(" + res.kind + ")，退回 Cookie 直连再试一次");
          signByCookie(auth).then(function (r2) {
            if (r2.kind === "ok") {
              finish("签到成功", r2.msg);
            } else if (r2.kind === "signed") {
              finish("今日已签到", r2.msg);
            } else if (r2.kind === "risk") {
              finish("被携程风控拦住", r2.msg + "｜需要在小程序里手动点一次签到");
            } else if (r2.kind === "auth") {
              $prefs.removeValueForKey(PREFS_AUTH);
              finish("凭证已失效", "重开携程小程序会员页重抓｜" + r2.msg);
            } else {
              finish("签到失败", r2.msg);
            }
          });
          return;
        }
        if (res.kind === "risk") {
          finish("被携程风控拦住", res.msg + "｜需要在小程序里手动点一次签到");
          return;
        }
        finish("签到失败", res.msg);
      };
    }

    if (auth.signTemplate && auth.signTemplate.headers) {
      signByTemplate(auth).then(fallbackIfNeeded("template"));
    } else {
      log("没有真机签到模板，直接 Cookie 直连（可能被风控拦）");
      signByCookie(auth).then(fallbackIfNeeded("cookie"));
    }
  });
}

/* ==================== 抓包模式 ==================== */
function capture() {
  var headers = $request.headers || {};
  var url = String($request.url || "");
  var body = typeof $request.body !== "undefined" && $request.body !== null ? String($request.body) : "";
  var bare = url.replace(/\?.*$/, "");

  var prev = $prefs.valueForKey(PREFS_AUTH);
  var auth = {};
  if (prev) {
    try {
      auth = JSON.parse(prev) || {};
    } catch (e) {
      auth = {};
    }
  }
  auth.cookie = auth.cookie || {};
  var changed = false;

  var cookieText = getHeader(headers, "cookie");
  if (cookieText) {
    var parsed = parseCookie(cookieText);
    var track = ["cticket", "DUID", "_udl", "GUID", "_bfa", "MKT_CKID", "CT_View_Code"];
    for (var i = 0; i < track.length; i++) {
      var k = track[i];
      if (parsed[k] && parsed[k] !== auth.cookie[k]) {
        if (k === "cticket") {
          changed = true;
        }
        auth.cookie[k] = parsed[k];
      }
    }
  }

  var ua = getHeader(headers, "user-agent");
  if (ua) {
    auth.ua = ua;
  }

  /* 保留一份通用头（去掉 Cookie/传输头），任务里复用，尽量贴着真机 */
  if (/\/restapi\/soa2\//.test(bare)) {
    auth.commonHeaders = cleanHeaders(headers);
  }

  /* 命中真机签到请求 -> 存成模板 */
  if (/\/signToday/i.test(bare)) {
    auth.signTemplate = {
      url: url,
      headers: cleanHeaders(headers),
      body: body,
      savedAt: Date.now()
    };
    var m = String(body || "").match(/"openId"\s*:\s*"([^"]+)"/);
    if (m) {
      auth.openId = m[1];
    }
    $notify("携程会员", "✅ 已抓到签到模板", "之后定时任务就照这个请求签到");
  } else if (changed) {
    $notify("携程会员", "✅ 凭证已保存", "定时任务可以自动签到了");
  }

  if (!auth.cookie.cticket) {
    log("这次请求没带 cticket，跳过：" + bare);
    $done({});
    return;
  }

  auth.updateTime = Date.now();
  $prefs.setValueForKey(JSON.stringify(auth), PREFS_AUTH);
  log("已保存 cookie: cticket=" + mask(auth.cookie.cticket) + " duid=" + mask(auth.cookie.DUID || "") + (auth.openId ? " openId=" + mask(auth.openId) : ""));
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
