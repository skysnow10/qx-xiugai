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
 * 2026-12-22 真机抓包比对后的关键修正：真实签到请求的鉴权是 Cookie: userToken=<sId>，
 * 不是 sId 请求头；另需 Client-Platform: WX-MP、iPhone 微信小程序 UA、Referer 用 cdn.huazhu.com 根路径。
 * 少了这些会被风控判为「账号存在风险 9002」。
 */

var PREFS_AUTH = "huazhu_auth_info";
var DEBUG = true;

var MINI_APP_ID = "wx286efc12868f2559";
var PACKAGE_VERSION = "580";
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

function mask(value) {
  value = String(value || "");
  if (!value) {
    return "";
  }
  if (value.length <= 12) {
    return value.slice(0, 3) + "***";
  }
  return value.slice(0, 6) + "***" + value.slice(-6);
}

/* 签到活动页（H5，cdn.huazhu.com）的真实头，照真机抄 */
function gameHeaders(sId) {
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
    "sId": sId || "",
    "Cookie": "userToken=" + (sId || "")
  };
}

function postHeaders(sId) {
  var h = gameHeaders(sId);
  h["Content-Type"] = "application/json;charset=UTF-8";
  return h;
}

function ok(data) {
  if (!data) {
    return false;
  }
  return String(data.businessCode) === "1000" || Number(data.code) === 200;
}

function short(value, max) {
  max = max || 300;
  if (value === undefined || value === null) {
    return "";
  }
  var text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > max ? text.substring(0, max) + "..." : text;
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
    log("← " + st + " " + short(text, 300));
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

/* ==================== 业务 ==================== */
function queryMember(sId) {
  return fetchJson("POST", PERSONAL_BASE + "/personalCenter/rightAndInterest/getBriefInfo", postHeaders(sId), {}).then(function (r) {
    if (r.status === 200 && ok(r.json)) {
      var content = (r.json && r.json.content) || {};
      var basic = content.basicInfo || {};
      var level = content.standardLevelInfo || {};
      return {
        ok: true,
        memberId: basic.memberId || "",
        msg: "会员：" + (basic.name || basic.mobile || "-") +
          "，等级：" + (basic.memberLevelText || level.levelText || "-") +
          "，积分：" + (basic.point === undefined || basic.point === null ? "-" : basic.point) +
          "，30天到期：" + (basic.expireDay30Point === undefined ? 0 : basic.expireDay30Point) +
          "，升级：" + (level.upgradeText || "-")
      };
    }
    var expired = r.status === 401 || r.status === 403 ||
      (r.json && String(r.json.businessCode) !== "1000" && Number(r.json.code) !== 200);
    return { ok: false, expired: expired, msg: "会员查询失败 HTTP " + r.status + " " + short(r.text, 150) };
  });
}

function querySignHeader(sId) {
  return fetchJson("GET", SIGN_BASE + "/game/sign_header", gameHeaders(sId)).then(function (r) {
    if (r.status === 200 && ok(r.json)) {
      var info = (r.json && r.json.content) || {};
      return { ok: true, info: info };
    }
    return { ok: false, text: r.text, status: r.status };
  });
}

function doSign(sId) {
  return querySignHeader(sId).then(function (before) {
    if (!before.ok) {
      return { result: "查询签到状态失败 HTTP " + before.status + " " + short(before.text, 150) };
    }
    var info = before.info || {};
    if (info.signToday) {
      return {
        result: "今日已签到（年签 " + (info.yearSignInCount === undefined ? "-" : info.yearSignInCount) + " 次）"
      };
    }
    var date = Math.floor(Date.now() / 1000);
    return fetchJson("GET", SIGN_BASE + "/game/sign_in?date=" + date, gameHeaders(sId)).then(function (r) {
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
        return { result: "被风控拦了（9002 账号存在风险），明天再试一次，别连续刷" };
      }
      return { result: "签到失败 HTTP " + r.status + " " + short(r.text, 150) };
    });
  });
}

function finish(title, body) {
  log("结束：" + title + " | " + body);
  $notify("华住会签到", title, body);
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
  if (!auth || !auth.sId) {
    finish("没有凭证", "先打开华住会小程序进签到页，让 QX 抓一次 sId");
    return;
  }
  log("使用凭证 sId=" + mask(auth.sId));

  doSign(auth.sId).then(function (out) {
    log("签到结果：" + out.result);
    return queryMember(auth.sId).then(function (m) {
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

function capture() {
  var headers = $request.headers || {};
  var url = $request.url || "";
  var sId = getHeader(headers, "sId");
  if (!sId) {
    sId = getHeader(headers, "sid");
  }
  if (!sId) {
    sId = parseCookieToken(getHeader(headers, "cookie"));
  }
  if (!sId) {
    log("这次请求没带 sId，跳过：" + url.replace(/\?.*/, ""));
    $done({});
    return;
  }
  var old = "";
  var prev = $prefs.valueForKey(PREFS_AUTH);
  if (prev) {
    try {
      old = JSON.parse(prev).sId || "";
    } catch (e) {}
  }
  var info = {
    sId: sId,
    referer: getHeader(headers, "referer"),
    clientPlatform: getHeader(headers, "client-platform"),
    updateTime: Date.now()
  };
  $prefs.setValueForKey(JSON.stringify(info), PREFS_AUTH);
  log("凭证已保存 sId=" + mask(sId));
  if (sId !== old) {
    $notify("华住会", "✅ 凭证已保存", "定时任务可以自动签到了");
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
