/*
 * 华住会 签到 + 会员信息（QuantumultX）
 * 仓库: https://github.com/skysnow10/qx-xiugai
 * 路径: checkin/huazhu.js
 *
 * ===== QX 配置（三块都要加）=====
 * [rewrite_local]
 * ^https:\/\/(hweb-minilogin|hweb-personalcenter)\.huazhu\.com\/ url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/huazhu.js
 * ^https:\/\/appgw\.huazhu\.com\/ url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/huazhu.js
 *
 * [task_local]
 * 35 8 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/huazhu.js, tag=华住会签到, enabled=true
 *
 * [MITM]
 * hostname = hweb-minilogin.huazhu.com, hweb-personalcenter.huazhu.com, appgw.huazhu.com
 *
 * ===== 说明 =====
 * 原青龙脚本靠 wx_server 用 openid 换 code 登录，手机上访问不到那台机器，这里改成「抓 sId」路线。
 *
 * 2026-12-22 真机抓包比对：真实签到请求的鉴权是 Cookie: userToken=<sId>，不是 sId 请求头；
 *   另需 Client-Platform: WX-MP、iPhone 微信小程序 UA、Referer 用 cdn.huazhu.com 根路径。
 *
 * 2026-12-24 抓到真机 sign_in 本体，9002「账号存在风险」的真因定死：
 *   真机请求是 GET /game/sign_in?date=<epoch秒>&deviceToken=v2:<255 字符密文>
 *   缺 deviceToken 就被风控判成非真机 —— 与账号历史无关（换新号不带照样 9002，带上就成功）。
 *   deviceToken 由 duhu.huazhu.com 的 TrustDevice 设备指纹 SDK（fp.js / profile.json）现场签发，
 *   QX 里算不出来，只能「用户手动签一次 → QX 抓下来存住 → 脚本复用」，过期后再手动播种一次。
 */

var PREFS_AUTH = "huazhu_auth_info";
var PREFS_RISK = "huazhu_risk_until";
var PREFS_NOTICE = "huazhu_notice_time";
var DEBUG = true;

var RISK_DAYS = 7;
var NOTICE_GAP = 12 * 3600 * 1000;

var MINI_APP_ID = "wx286efc12868f2559";
var PERSONAL_BASE = "https://hweb-personalcenter.huazhu.com";
var SIGN_BASE = "https://appgw.huazhu.com";

var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.61(0x18003d39) NetType/WIFI Language/zh_CN miniProgram/" + MINI_APP_ID;

function log(msg) {
  if (DEBUG) {
    console.log("[HZH] " + msg);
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

// 脱敏：只留尾 4 位 + 长度，不露前缀（前缀可能带格式标记或 JWT 头）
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

// 手机号脱敏：保留前 3 后 4，中间打 ****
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

// 备用：需要截断原文时用（当前响应体一律走 safeBodySummary，保留避免以后重写）
function short(value, max) {
  max = max || 300;
  if (value === undefined || value === null) {
    return "";
  }
  var text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > max ? text.substring(0, max) + "..." : text;
}

// 脱敏：响应体只报长度 / 字段名 / 业务码，绝不打印字段值。
// 会员姓名与手机号不靠这里输出（由 queryMember 单独打），身份证号、会员卡号因此不会出现在日志与通知里
function safeBodySummary(text) {
  var s = String(text || "");
  try {
    var j = JSON.parse(s);
    if (j && typeof j === "object") {
      var parts = ["长度 " + s.length, "字段 " + Object.keys(j).slice(0, 8).join(",")];
      var c = (j.code !== undefined ? j.code : (j.errorCode !== undefined ? j.errorCode : j.errcode));
      if (c !== undefined) parts.push("code=" + c);
      if (j.businessCode !== undefined) parts.push("businessCode=" + j.businessCode);
      var inner = (j.content && typeof j.content === "object") ? j.content : ((j.data && typeof j.data === "object") ? j.data : null);
      if (inner) parts.push("内层字段 " + Object.keys(inner).slice(0, 10).join(","));
      return parts.join(" | ");
    }
  } catch (e) {}
  return "长度 " + s.length + "（非JSON）";
}

function parseQueryToken(url, name) {
  var m = String(url || "").match(new RegExp("[?&]" + name + "=([^&]+)"));
  if (!m) {
    return "";
  }
  var v = m[1];
  try {
    v = decodeURIComponent(v);
  } catch (e) {}
  return v;
}

function parseCookieToken(cookie) {
  var m = String(cookie || "").match(/userToken=([^;]+)/);
  if (!m) {
    return "";
  }
  var v = m[1].trim();
  try {
    v = decodeURIComponent(v);
  } catch (e) {}
  return v;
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

/* 真机 Cookie 三件套：两个 tea 埋点 + userToken。抓到整串就存整串，只把 userToken 换成当前账号 */
function buildCookie(auth) {
  var c = String(auth.cookie || "");
  var sId = String(auth.sId || "");
  if (!c) {
    return "userToken=" + sId;
  }
  if (/userToken=[^;]*/.test(c)) {
    return c.replace(/userToken=[^;]*/g, "userToken=" + sId);
  }
  return c + "; userToken=" + sId;
}

/* 签到活动页（H5，cdn.huazhu.com）的真实头，照真机抄 */
function gameHeaders(auth) {
  auth = auth || {};
  return {
    "User-Agent": UA,
    "Accept": "application/json, text/plain, */*",
    "Accept-Language": "zh-CN,zh-Hans;q=0.9",
    "Origin": "https://cdn.huazhu.com",
    "Referer": "https://cdn.huazhu.com/",
    "Client-Platform": "WX-MP",
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-site",
    "Cookie": buildCookie(auth)
  };
}

function postHeaders(auth) {
  var h = gameHeaders(auth);
  h["Content-Type"] = "application/json;charset=UTF-8";
  return h;
}

function ok(data) {
  if (!data) {
    return false;
  }
  return String(data.businessCode) === "1000" || Number(data.code) === 200;
}

function fetchJson(method, url, headers, body) {
  var opt = { url: url, method: method, headers: headers };
  if (method === "POST") {
    opt.body = typeof body === "string" ? body : JSON.stringify(body || {});
  }
  log("→ " + method + " " + url.replace(/\?.*/, ""));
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
    log("✗ 请求失败：" + (err && err.error ? err.error : "") + " " + url.replace(/\?.*/, ""));
    return { status: 0, json: null, text: "" };
  });
}

/* ==================== 风控冷静期 ==================== */
function riskUntil() {
  var v = $prefs.valueForKey(PREFS_RISK);
  var t = Number(v || 0);
  return isNaN(t) ? 0 : t;
}

function riskBlocked() {
  return riskUntil() > Date.now();
}

function setRisk() {
  var until = Date.now() + RISK_DAYS * 24 * 3600 * 1000;
  $prefs.setValueForKey(String(until), PREFS_RISK);
  return until;
}

function fmtTime(ms) {
  var d = new Date(ms);
  var p = function (n) {
    return n < 10 ? "0" + n : "" + n;
  };
  return (d.getMonth() + 1) + "-" + p(d.getDate()) + " " + p(d.getHours()) + ":" + p(d.getMinutes());
}

function noticeOnce(title, body) {
  var last = Number($prefs.valueForKey(PREFS_NOTICE) || 0);
  if (last && Date.now() - last < NOTICE_GAP) {
    log("通知已发过，忽略：" + title);
    return;
  }
  $prefs.setValueForKey(String(Date.now()), PREFS_NOTICE);
  $notify("华住会签到", title, body);
}

/* ==================== 业务 ==================== */
function queryMember(auth) {
  return fetchJson("POST", PERSONAL_BASE + "/personalCenter/rightAndInterest/getBriefInfo", postHeaders(auth), {}).then(function (r) {
    if (r.status === 200 && ok(r.json)) {
      var content = (r.json && r.json.content) || {};
      var basic = content.basicInfo || {};
      var level = content.standardLevelInfo || {};
      log("会员：" + (basic.name || "-") + " ｜ 手机：" + maskPhone(basic.mobile));
      return {
        ok: true,
        memberId: basic.memberId || "",
        msg: "会员：" + (basic.name || maskPhone(basic.mobile) || "-") +
          "，等级：" + (basic.memberLevelText || level.levelText || "-") +
          "，积分：" + (basic.point === undefined || basic.point === null ? "-" : basic.point) +
          "，30天到期：" + (basic.expireDay30Point === undefined ? 0 : basic.expireDay30Point) +
          "，升级：" + (level.upgradeText || "-")
      };
    }
    var expired = r.status === 401 || r.status === 403 ||
      (r.json && String(r.json.businessCode) !== "1000" && Number(r.json.code) !== 200);
    return { ok: false, expired: expired, msg: "会员查询失败 HTTP " + r.status + " " + safeBodySummary(r.text) };
  });
}

function querySignHeader(auth) {
  return fetchJson("GET", SIGN_BASE + "/game/sign_header", gameHeaders(auth)).then(function (r) {
    if (r.status === 200 && ok(r.json)) {
      var info = (r.json && r.json.content) || {};
      return { ok: true, info: info };
    }
    return { ok: false, text: r.text, status: r.status };
  });
}

function doSign(auth) {
  return querySignHeader(auth).then(function (before) {
    if (!before.ok) {
      return { result: "查询签到状态失败 HTTP " + before.status + " " + safeBodySummary(before.text) };
    }
    var info = before.info || {};
    if (info.signToday) {
      return {
        result: "今日已签到（年签 " + (info.yearSignInCount === undefined ? "-" : info.yearSignInCount) + " 次）"
      };
    }
    if (!auth.deviceToken) {
      return { result: "缺设备指纹 deviceToken，未发签到（请手动点一次）", needSeed: true };
    }
    if (riskBlocked()) {
      return { result: "风控冷静期中，跳过签到（" + fmtTime(riskUntil()) + " 后再试）" };
    }
    /* 真机进页面会先拉 sign_alert，再点签到 */
    return fetchJson("GET", SIGN_BASE + "/game/sign_alert", gameHeaders(auth)).then(function () {
      var date = Math.floor(Date.now() / 1000);
      var url = SIGN_BASE + "/game/sign_in?date=" + date + "&deviceToken=" + encodeURIComponent(auth.deviceToken);
      return fetchJson("GET", url, gameHeaders(auth));
    }).then(function (r) {
      var d = r.json;
      if (r.status === 200 && ok(d)) {
        var c = (d && d.content) || {};
        return {
          result: "签到成功，+" + (c.point === undefined ? "-" : c.point) + " 积分，活跃值 " +
            (c.activityPoints === undefined ? "-" : c.activityPoints) +
            "，年签到 " + (c.yearSignInCount === undefined ? "-" : c.yearSignInCount)
        };
      }
      if (d && String(d.businessCode) === "5010") {
        return { result: "今日已签到（接口提示 5010）" };
      }
      if (d && String(d.code) === "9002") {
        var until = setRisk();
        return {
          result: "被风控拦了（9002），已进入 " + RISK_DAYS + " 天冷静期到 " + fmtTime(until) + "，期间不再请求签到",
          risk: true
        };
      }
      return { result: "签到失败 HTTP " + r.status + " " + safeBodySummary(r.text) };
    });
  });
}

function finish(title, body) {
  log("结束：" + title + " | " + body);
  $notify("华住会签到", title, body);
  $done();
}

function runTask() {
  var auth = readAuth();
  if (!auth || !auth.sId) {
    finish("没有凭证", "先打开华住会小程序进签到页，让 QX 抓一次 sId");
    return;
  }
  log("使用凭证 sId=" + mask(auth.sId) + " deviceToken=" + (auth.deviceToken ? mask(auth.deviceToken) : "无"));

  doSign(auth).then(function (out) {
    log("签到结果：" + out.result);
    if (out.needSeed) {
      noticeOnce("缺设备指纹", "手动打开华住会小程序点一次签到，QX 会顺手抓 deviceToken，之后脚本就能自动签");
      $done();
      return;
    }
    return queryMember(auth).then(function (m) {
      if (!m.ok && m.expired) {
        $prefs.removeValueForKey(PREFS_AUTH);
        finish("sId 已失效", out.result + "；重开一次华住会小程序签到页重抓即可");
        return;
      }
      finish(out.result, m.msg);
    });
  });
}

/* ==================== 抓包模式 ==================== */
function capture() {
  var headers = $request.headers || {};
  var url = $request.url || "";
  var cookie = getHeader(headers, "cookie");

  var sId = getHeader(headers, "sId");
  if (!sId) {
    sId = parseCookieToken(cookie);
  }
  /* 2026-12-24：真机的设备指纹只在 sign_in 的 query 里出现，必须靠手动点一次签到播种 */
  var deviceToken = parseQueryToken(url, "deviceToken");

  var prev = readAuth();
  if (!sId && !deviceToken) {
    log("这次请求没带 sId / deviceToken，跳过：" + url.replace(/\?.*/, ""));
    $done({});
    return;
  }

  var info = {
    sId: sId || prev.sId || "",
    deviceToken: deviceToken || prev.deviceToken || "",
    cookie: cookie || prev.cookie || "",
    referer: getHeader(headers, "referer") || prev.referer || "",
    clientPlatform: getHeader(headers, "client-platform") || prev.clientPlatform || "",
    updateTime: Date.now()
  };
  $prefs.setValueForKey(JSON.stringify(info), PREFS_AUTH);

  var sIdChanged = info.sId && info.sId !== prev.sId;
  var tokenChanged = info.deviceToken && info.deviceToken !== prev.deviceToken;
  log("凭证已保存 sId=" + mask(info.sId) + " deviceToken=" + (info.deviceToken ? mask(info.deviceToken) : "无"));
  if (sIdChanged && tokenChanged) {
    $notify("华住会", "✅ 凭证 + 设备指纹已保存", "定时任务可以自动签到了");
  } else if (tokenChanged) {
    $notify("华住会", "✅ 设备指纹已保存", "deviceToken 已更新，脚本可以自动签到了");
  } else if (sIdChanged) {
    $notify("华住会", "✅ 凭证已保存", "换了账号？手动点一次签到补上 deviceToken");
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
