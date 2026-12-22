/*
 * 途虎养车 签到 + 积分查询（QuantumultX）
 * 仓库: https://github.com/skysnow10/qx-xiugai
 * 路径: checkin/tuhu.js
 *
 * ===== QX 配置（三块都要加）=====
 * [rewrite_local]
 * ^https:\/\/cl-gateway\.tuhu\.cn\/ url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/tuhu.js
 *
 * [task_local]
 * 24 8 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/tuhu.js, tag=途虎养车签到, enabled=true
 *
 * [MITM]
 * hostname = cl-gateway.tuhu.cn
 *
 * ===== 说明 =====
 * 原青龙脚本靠 wx_server 用 openid 换 code 静默登录，手机上访问不到那台机器，这里改成「抓 userSession」路线：
 * 你在途虎养车小程序里点开积分中心，脚本就把 Authorization: Bearer 那一串连同设备指纹头（distinct_id /
 * deviceId / fingerprint / version / currentPage）一起存下来，定时任务原样回放去签到。
 * userSession 过期时会清掉本地凭证并通知你重开一次小程序重抓。
 */

var PREFS_AUTH = "tuhu_auth_info";
var DEBUG = true;

var API_HOST = "https://cl-gateway.tuhu.cn";
var EP_SIGN_INFO = "/cl-common-api/api/member/getSignInInfo";
var EP_SIGN_SUBMIT = "/cl-common-api/api/dailyCheckIn/userCheckIn";
var OK_CODE = 10000;

var MINI_APP_ID = "wx27d20205249c56a3";
var PAGE_VERSION = "1319";
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36 MicroMessenger/7.0.20.1781(0x6700143B) NetType/WIFI MiniProgramEnv/Windows WindowsWechat/WMPF";

function log(msg) {
  if (DEBUG) {
    console.log("[THYC] " + msg);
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
  if (value.length <= 14) {
    return value.slice(0, 4) + "***";
  }
  return value.slice(0, 8) + "***" + value.slice(-6);
}

function toInt(v) {
  var n = parseInt(v, 10);
  return isNaN(n) ? 0 : n;
}

function short(value, max) {
  max = max || 300;
  if (value === undefined || value === null) {
    return "";
  }
  var text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length > max ? text.substring(0, max) + "..." : text;
}

function apiHeaders(auth) {
  var h = {
    "xweb_xhr": "1",
    "distinct_id": auth.distinctId || "",
    "currentPage": auth.currentPage || "memberMallPackage/pages/pointCenter/pointCenter",
    "deviceId": auth.deviceId || "",
    "authType": "oauth",
    "api_level": "2",
    "vehicleClass": "CAR",
    "channel": "wechat-miniprogram",
    "Content-Type": "application/json",
    "fingerprint": auth.fingerprint || "",
    "User-Agent": auth.ua || UA,
    "version": auth.version || "7.62.8",
    "Accept": "*/*",
    "Sec-Fetch-Site": "cross-site",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Dest": "empty",
    "Referer": "https://servicewechat.com/" + MINI_APP_ID + "/" + (auth.pageVersion || PAGE_VERSION) + "/page-frame.html",
    "Accept-Language": "zh-CN,zh;q=0.9"
  };
  if (auth.token) {
    h["Authorization"] = "Bearer " + auth.token;
  }
  return h;
}

function fetchJson(apiPath, data, auth) {
  var opt = {
    url: API_HOST + apiPath,
    method: "POST",
    headers: apiHeaders(auth),
    body: JSON.stringify(data || {})
  };
  log("→ POST " + apiPath);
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
    log("✗ 请求失败：" + (err && err.error ? err.error : "") + " " + apiPath);
    return { status: 0, json: null, text: "" };
  });
}

function resMsg(res) {
  if (!res || !res.json) {
    return res && res.status ? "HTTP " + res.status : "无返回";
  }
  return String(res.json.message || res.json.msg || short(res.json, 150));
}

function isTokenProblem(text) {
  return /token|登录|未授权|失效|过期|未登录|鉴权|401/i.test(String(text || ""));
}

/* ==================== 业务 ==================== */
function getSignInfo(auth) {
  return fetchJson(EP_SIGN_INFO, { channel: "WXAPP" }, auth).then(function (r) {
    var d = (r.json && r.json.data) || {};
    var okCode = r.json && Number(r.json.code) === OK_CODE;
    if (!okCode) {
      return { ok: false, msg: resMsg(r), text: r.text };
    }
    return {
      ok: true,
      signed: !!d.signInStatus,
      integral: toInt(d.userIntegral)
    };
  });
}

function submitSign(auth) {
  return fetchJson(EP_SIGN_SUBMIT, { channel: "WXAPP" }, auth).then(function (r) {
    var d = (r.json && r.json.data) || {};
    if (r.json && Number(r.json.code) === OK_CODE) {
      return { ok: true, reward: toInt(d.rewardIntegral), days: toInt(d.continuousDays) };
    }
    return { ok: false, msg: resMsg(r), text: r.text };
  });
}

function finish(title, body) {
  log("结束：" + title + " | " + body);
  $notify("途虎养车签到", title, body);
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
  if (!auth || !auth.token) {
    finish("没有凭证", "先打开途虎养车小程序进积分中心，让 QX 抓一次 userSession");
    return;
  }
  log("使用凭证 token=" + mask(auth.token));

  getSignInfo(auth).then(function (info) {
    if (!info.ok) {
      if (isTokenProblem(info.text) || isTokenProblem(info.msg)) {
        $prefs.removeValueForKey(PREFS_AUTH);
        finish("userSession 已失效", "重开一次途虎养车小程序积分中心重抓即可｜" + info.msg);
        return;
      }
      finish("查询签到状态失败", info.msg);
      return;
    }
    if (info.signed) {
      finish("今日已签到", "当前积分 " + info.integral);
      return;
    }
    log("未签到，当前积分 " + info.integral + "，开始签到");
    submitSign(auth).then(function (r) {
      if (r.ok) {
        return getSignInfo(auth).then(function (after) {
          var tail = after.ok ? "，当前积分 " + after.integral : "";
          finish("签到成功 +" + r.reward + " 积分", "连续签到 " + r.days + " 天" + tail);
        });
      }
      if (/已签|签到过|重复|已完成/.test(String(r.msg))) {
        finish("今日已签到", r.msg);
        return;
      }
      finish("签到失败", r.msg);
    });
  });
}

/* ==================== 抓包模式 ==================== */
function capture() {
  var headers = $request.headers || {};
  var url = $request.url || "";
  var authHeader = getHeader(headers, "authorization");
  var token = "";
  var m = String(authHeader || "").match(/Bearer\s+(.+)$/i);
  if (m) {
    token = m[1].trim();
  }
  if (!token) {
    log("这次请求没带 Bearer，跳过：" + url.replace(/\?.*/, ""));
    $done({});
    return;
  }
  var old = "";
  var prev = $prefs.valueForKey(PREFS_AUTH);
  if (prev) {
    try {
      old = JSON.parse(prev).token || "";
    } catch (e) {}
  }
  var referer = getHeader(headers, "referer");
  var pageVersion = "";
  var pm = referer.match(/servicewechat\.com\/[^\/]+\/(\d+)\//);
  if (pm) {
    pageVersion = pm[1];
  }
  var info = {
    token: token,
    distinctId: getHeader(headers, "distinct_id") || getHeader(headers, "distinct-id"),
    deviceId: getHeader(headers, "deviceId"),
    fingerprint: getHeader(headers, "fingerprint"),
    version: getHeader(headers, "version"),
    currentPage: getHeader(headers, "currentPage") || getHeader(headers, "currentpage"),
    pageVersion: pageVersion,
    ua: getHeader(headers, "user-agent"),
    updateTime: Date.now()
  };
  $prefs.setValueForKey(JSON.stringify(info), PREFS_AUTH);
  log("凭证已保存 token=" + mask(token) + " deviceId=" + mask(info.deviceId));
  if (token !== old) {
    $notify("途虎养车", "✅ 凭证已保存", "定时任务可以自动签到了");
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
