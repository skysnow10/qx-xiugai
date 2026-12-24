/*
 * 影视飓风 小程序签到（QuantumultX）
 * 仓库: https://github.com/skysnow10/qx-xiugai
 * 路径: checkin/yingshujufeng.js
 *
 * ===== QX 配置（三块都要加）=====
 * [rewrite_local]（已并入 checkin/capture.conf，用 rewrite_remote 引用即可）
 * ^https:\/\/h5\.youzan\.com\/wscump\/ url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/yingshujufeng.js
 *
 * [task_local]
 * 28 8 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/yingshujufeng.js, tag=影视飓风签到, enabled=true
 *
 * [MITM]
 * hostname = h5.youzan.com
 *
 * ===== 说明 =====
 * 原青龙脚本（作者 sm）靠 wx_server 用 openid 换 code，再调 /wscshop/weapp/authorize.json 换 access_token。
 * 有赞的 access_token 是直接拼在 URL query 里的（app_id / kdt_id / access_token），
 * QX 抓包从 $request.url 就能取到，所以登录链路、wx_server、clientSecret 全部不需要。
 * 同一个请求里的 Extra-Data（含 sid）、Cookie、UA、Referer 一并存下来复用。
 *
 * 用法：QX 开着 MITM，打开影视飓风小程序进签到页即可（进页面就会请求 show_checkin_page_v2）。
 * 多账号：QX 只存当前抓到的这一个，换号要切小程序账号再进一次签到页。
 */

var PREFS_AUTH = "ysjf_auth_info";
var DEBUG = true;

var MINI_APP_ID = "wx92782ef90ebc836d";
var KDT_ID = "149536603";
var USER_VERSION = "2.226.7.101";
var PAGE_VERSION = "17";
var API_BASE = "https://h5.youzan.com";
var EP_SHOW = "/wscump/checkin/show_checkin_page_v2.json";
var EP_CHECKIN = "/wscump/checkin/checkinV2.json";
var EP_POINTS = "/wscump/integral/user_points.json";

var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) MicroMessenger/3.9.12 MiniProgramEnv/Windows WindowsWechat/WMPF";

function log(msg) {
  if (DEBUG) {
    console.log("[YSJF] " + msg);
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

// 脱敏：响应体只报长度 / 字段名 / 业务码，绝不打印字段值
// 有赞结构：{code, msg, data:{...}}，只展开到 data 这一层的字段名
function safeBodySummary(text) {
  var s = String(text || "");
  try {
    var j = JSON.parse(s);
    if (j && typeof j === "object") {
      var parts = ["长度 " + s.length, "字段 " + Object.keys(j).slice(0, 8).join(",")];
      if (j.code !== undefined) parts.push("code=" + j.code);
      var m = j.msg || j.message || "";
      if (m) parts.push("msg=" + String(m).slice(0, 60));
      var d = j.data;
      if (d && typeof d === "object") {
        parts.push("内层字段 " + Object.keys(d).slice(0, 10).join(","));
      }
      return parts.join(" | ");
    }
  } catch (e) {}
  return "长度 " + s.length + "（非JSON）";
}

function parseQuery(url) {
  var out = {};
  var q = String(url || "").split("?")[1] || "";
  var parts = q.split("&");
  for (var i = 0; i < parts.length; i++) {
    var p = parts[i];
    var idx = p.indexOf("=");
    if (idx > 0) {
      var k = p.substring(0, idx);
      var v = p.substring(idx + 1);
      try {
        v = decodeURIComponent(v);
      } catch (e) {}
      out[k] = v;
    }
  }
  return out;
}

function pickSid(extra) {
  try {
    var j = JSON.parse(String(extra || ""));
    return String(j.sid || "");
  } catch (e) {
    return "";
  }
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

/* 有赞要求 Extra-Data 里带 sid / 版本 / 端标识；抓包存了原串就直接复用 */
function buildExtraData(auth) {
  if (auth.extraData) {
    return auth.extraData;
  }
  return JSON.stringify({
    sid: auth.sid || "",
    version: USER_VERSION,
    clientType: "weapp-miniprogram",
    client: "weapp",
    bizEnv: "wsc"
  });
}

function buildHeaders(auth) {
  var h = {
    "User-Agent": auth.ua || UA,
    "Referer": auth.referer || ("https://servicewechat.com/" + MINI_APP_ID + "/" + PAGE_VERSION + "/page-frame.html"),
    "Accept": "*/*",
    "Extra-Data": buildExtraData(auth)
  };
  if (auth.cookie) {
    h["Cookie"] = auth.cookie;
  }
  return h;
}

function buildUrl(auth, path, params) {
  var q = [
    "app_id=" + encodeURIComponent(auth.appId || MINI_APP_ID),
    "kdt_id=" + encodeURIComponent(auth.kdtId || KDT_ID),
    "access_token=" + encodeURIComponent(auth.accessToken || "")
  ];
  var keys = params ? Object.keys(params) : [];
  for (var i = 0; i < keys.length; i++) {
    q.push(keys[i] + "=" + encodeURIComponent(params[keys[i]]));
  }
  return (auth.apiBase || API_BASE) + path + "?" + q.join("&");
}

function get(auth, path, params) {
  var url = buildUrl(auth, path, params);
  log("→ GET " + path);
  return $task.fetch({ url: url, method: "GET", headers: buildHeaders(auth) }).then(function (resp) {
    var text = resp && resp.body ? String(resp.body) : "";
    var st = resp ? (typeof resp.statusCode !== "undefined" ? resp.statusCode : resp.status) : "无状态";
    var setCookie = "";
    if (resp && resp.headers) {
      setCookie = resp.headers["set-cookie"] || resp.headers["Set-Cookie"] || "";
    }
    if (setCookie) {
      var list = typeof setCookie === "string" ? [setCookie] : setCookie;
      var pairs = [];
      for (var i = 0; i < list.length; i++) {
        pairs.push(String(list[i]).split(";")[0]);
      }
      if (pairs.length) {
        auth.cookie = pairs.join("; ");
      }
    }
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

function isTokenError(msg) {
  return /access_token|token|登录|授权|invalid session|session/i.test(String(msg || ""));
}

function finish(title, body) {
  log("结束：" + title + " | " + body);
  $notify("影视飓风签到", title, body);
  $done();
}

/* ==================== 业务 ==================== */
function showCheckinPage(auth) {
  return get(auth, EP_SHOW, null).then(function (r) {
    if (r.status === 200 && r.json && Number(r.json.code) === 0) {
      var d = r.json.data || {};
      return { ok: true, checkinId: d.checkinId || "", isShow: d.isShow === true };
    }
    var msg = r.json && r.json.msg ? String(r.json.msg) : "";
    return {
      ok: false,
      msg: msg || ("HTTP " + r.status + " " + safeBodySummary(r.text)),
      tokenError: isTokenError(msg)
    };
  });
}

function doCheckin(auth, checkinId) {
  return get(auth, EP_CHECKIN, { checkinId: checkinId }).then(function (r) {
    if (r.status === 200 && r.json && Number(r.json.code) === 0) {
      var d = r.json.data || {};
      var titles = [];
      var list = d.list || [];
      for (var i = 0; i < list.length; i++) {
        var infos = (list[i] && list[i].infos) || {};
        if (infos.title) {
          titles.push(infos.title);
        }
      }
      return { kind: "ok", msg: (d.desc || "签到成功") + (titles.length ? " " + titles.join(", ") : "") };
    }
    var msg = r.json && r.json.msg ? String(r.json.msg) : "";
    if (/已达最大参与次数|已签到|重复签到/.test(msg)) {
      return { kind: "signed", msg: msg };
    }
    if (isTokenError(msg)) {
      return { kind: "auth", msg: msg || "token 失效" };
    }
    return { kind: "fail", msg: msg || ("HTTP " + r.status + " " + safeBodySummary(r.text)) };
  });
}

function getPoints(auth) {
  return get(auth, EP_POINTS, null).then(function (r) {
    if (r.status === 200 && r.json && Number(r.json.code) === 0) {
      var d = r.json.data || {};
      var v = (d.current_points !== undefined ? d.current_points : d.real_points);
      return { ok: true, point: (v === undefined || v === null ? "" : v) };
    }
    return { ok: false, point: "" };
  });
}

/* ==================== 定时任务 ==================== */
function runTask() {
  var auth = readAuth();
  if (!auth || !auth.accessToken) {
    finish("没有凭证", "先打开影视飓风小程序进签到页，让 QX 抓一次 access_token");
    return;
  }
  log("使用凭证 token=" + mask(auth.accessToken) + " kdt=" + (auth.kdtId || KDT_ID) + " sid=" + (auth.sid ? mask(auth.sid) : "无"));

  showCheckinPage(auth).then(function (s) {
    if (!s.ok) {
      if (s.tokenError) {
        $prefs.removeValueForKey(PREFS_AUTH);
        finish("token 已失效", "重开影视飓风小程序进签到页重抓｜" + s.msg);
        return;
      }
      finish("查签到活动失败", s.msg);
      return;
    }
    log("签到活动 checkinId=" + (s.checkinId || "未获取") + " isShow=" + s.isShow);
    if (!s.checkinId) {
      finish("没有签到活动", "接口没返回 checkinId，可能活动未开或无权限");
      return;
    }
    return doCheckin(auth, s.checkinId).then(function (c) {
      log("签到结果：" + c.msg);
      if (c.kind === "auth") {
        $prefs.removeValueForKey(PREFS_AUTH);
        finish("token 已失效", "重开影视飓风小程序进签到页重抓｜" + c.msg);
        return;
      }
      var title = c.kind === "ok" ? "签到成功" : (c.kind === "signed" ? "今日已签到" : "签到失败");
      return getPoints(auth).then(function (p) {
        saveAuth(auth);
        finish(title, c.msg + (p.ok && p.point !== "" ? "｜当前积分 " + p.point : ""));
      });
    });
  });
}

/* ==================== 抓包模式 ==================== */
function capture() {
  var headers = $request.headers || {};
  var url = String($request.url || "");
  var qs = parseQuery(url);
  var bare = url.replace(/\?.*$/, "");

  if (!qs.access_token) {
    log("这次请求没带 access_token，跳过：" + bare);
    $done({});
    return;
  }

  var prev = readAuth();
  var extra = getHeader(headers, "extra-data");
  var auth = {
    accessToken: qs.access_token,
    appId: qs.app_id || prev.appId || MINI_APP_ID,
    kdtId: qs.kdt_id || prev.kdtId || KDT_ID,
    sid: pickSid(extra) || prev.sid || "",
    extraData: extra || prev.extraData || "",
    cookie: getHeader(headers, "cookie") || prev.cookie || "",
    referer: getHeader(headers, "referer") || prev.referer || "",
    ua: getHeader(headers, "user-agent") || prev.ua || "",
    updateTime: Date.now()
  };
  saveAuth(auth);

  var changed = auth.accessToken !== prev.accessToken;
  log("已保存凭证 token=" + mask(auth.accessToken) + " sid=" + (auth.sid ? mask(auth.sid) : "无") + " cookie=" + (auth.cookie ? "有" : "无"));
  if (changed) {
    $notify("影视飓风", "✅ 凭证已保存", "定时任务可以自动签到了");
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
