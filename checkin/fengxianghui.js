/*
@Name：一汽丰田丰享汇
@Author：skysnow10
@Desc：抓凭证 + 每日签到 二合一（ES5，补 sessionKey｜日志脱敏版）
[rewrite_local]
^https:\/\/fxh\.ftms\.com\.cn\/fxh-bff\/app\/membership\/(pointsSum|signIn|signInList) url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/fengxianghui.js
[task_local]
10 8 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/fengxianghui.js, tag=丰享汇签到, enabled=true
[MITM]
hostname = fxh.ftms.com.cn
*/

var HOST = "https://fxh.ftms.com.cn";
var AUTH_KEY = "fxh_auth_info";
var NOTICE_KEY = "fxh_notice_ts";
var DEBUG = true; // 日志常开便于排查：内容已脱敏（token 只打长度、响应体只打字段名和业务码），不含凭据原文
// 参考临渊版脚本：服务端校验的这个域名客户端是安卓微信小程序
var DEFAULT_UA = "Mozilla/5.0 (Linux; Android 12; M2012K11AC Build/SKQ1.220303.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/134.0.6998.136 Mobile Safari/537.36 XWEB/1340129 MMWEBSDK/20240301 MMWEBID/9871 MicroMessenger/8.0.48.2580(0x28003036) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN ABI/arm64 MiniProgramEnv/android";

if (typeof $request !== "undefined" && $request && $request.url) {
  capture();
} else {
  runTask();
}

// ================= 一、抓凭证：纯同步 =================
function capture() {
  try {
    var h = $request.headers || {};
    var auth = pickHeader(h, "authorization");
    log("抓包命中 " + String($request.url).split("?")[0]);
    log("auth=" + (auth ? "已获取（长度 " + String(auth).length + "）" : "无"));
    if (auth) {
      write(AUTH_KEY, JSON.stringify({
        authorization: auth,
        sessionKey: pickHeader(h, "sessionkey") || auth,
        ua: pickHeader(h, "user-agent"),
        referer: pickHeader(h, "referer"),
        cookie: pickHeader(h, "cookie"),
        headers: h,
        updateTime: Date.now()
      }));
      log("已存凭证，header keys=" + Object.keys(h).join(","));
      var last = Number(read(NOTICE_KEY) || 0);
      if (Date.now() - last > 60 * 1000) {
        write(NOTICE_KEY, String(Date.now()));
        notify("丰享汇", "✅ 登录凭证已保存", "定时任务会自动签到");
      }
    }
  } catch (e) {
    log("抓包异常 " + e);
  }
  $done({});
}

// ================= 二、定时签到 =================
function runTask() {
  var auth = null;
  try {
    auth = readAuth();
  } catch (e) {
    log("读凭证失败 " + e.message);
    notify("丰享汇签到失败", "本地无凭证", e.message || "请先打开小程序抓一次");
    return $done();
  }

  var headers = buildHeaders(auth);
  log("凭证长度 " + String(auth.authorization).length);
  log("回放 header keys=" + Object.keys(headers).join(","));

  var before = null;
  var member = null;

  queryMember(headers)
    .then(function (m) {
      member = m;
      return getPoints(headers);
    })
    .then(function (p) {
      before = p;
      log("签到前积分 " + p);
      return signIn(headers);
    })
    .then(function (res) {
      var already = isAlreadySigned(res);
      return sleep(800)
        .then(function () { return getPoints(headers); })
        .then(function (after) {
          var detail = [already ? "今日已签到（重复执行）" : "签到成功"];
          if (after !== null && after !== undefined) detail.push("当前积分 " + after);
          if (before !== null && after !== null && after > before) detail.push("本次 +" + (after - before));
          if (after !== null && after !== undefined) {
            log("签到后积分 " + after + (before !== null && after > before ? "（本次 +" + (after - before) + "）" : ""));
          }
          var head = (member && member.label) ? "账号 " + member.label + " ｜ " : "";
          notify("丰享汇签到", already ? "✅ 已完成" : "🎉 签到成功", head + detail.join(" ｜ "));
        });
    })
    .catch(function (e) {
      var msg = String((e && (e.message || e.msg)) || e || "未知错误");
      var authFail = (e && (e.code === 401 || e.code === 403)) || /token|登录|授权|auth|凭证/i.test(msg);
      log("失败 " + msg);
      notify("丰享汇签到失败", authFail ? "凭证类报错" : "运行异常", msg);
    })
    .then(finish, finish);

  function finish() { $done(); }
}

// 签到：服务端接受空 JSON body（已实测通过），失败直接报错，不再盲目改 form 重试
// 原 form 回退分支 body 为空、没带 customerid，注定失败还会多打一次签到请求，已移除
function signIn(headers) {
  return request("/fxh-bff/app/membership/signIn", "POST", {}, headers);
}

// ================= 三、基础能力 =================
function readAuth() {
  var raw = read(AUTH_KEY);
  if (!raw) {
    var e1 = new Error("存储里没找到 " + AUTH_KEY);
    e1.code = 401;
    throw e1;
  }
  var data = null;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    var e2 = new Error("凭证 JSON 解析失败");
    e2.code = 401;
    throw e2;
  }
  if (!data || !data.authorization) {
    var e3 = new Error("凭证里没有 authorization 字段");
    e3.code = 401;
    throw e3;
  }
  return data;
}

function buildHeaders(auth) {
  var h = {};
  var k;
  var saved = auth.headers || {};
  for (k in saved) {
    var lk = String(k).toLowerCase();
    if (lk === "host" || lk === "content-length" || lk === "connection") continue;
    h[k] = saved[k];
  }
  if (auth.authorization) {
    h["Authorization"] = auth.authorization;
    h["sessionKey"] = auth.sessionKey || auth.authorization;
  }
  h["Content-Type"] = "application/json";
  if (!pickHeader(h, "user-agent")) h["User-Agent"] = DEFAULT_UA;
  return h;
}

function request(path, method, body, headers) {
  var opt = { url: HOST + path, method: method, headers: headers, timeout: 15000 };
  if (method !== "GET" && method !== "HEAD") opt.body = JSON.stringify(body || {});
  return send(opt, path, method);
}

// 备用：需要发 form-urlencoded 时用（当前未调用，保留避免以后重写）
function requestRaw(path, method, body, headers) {
  var opt = { url: HOST + path, method: method, headers: headers, timeout: 15000 };
  if (method !== "GET" && method !== "HEAD") opt.body = body || "";
  return send(opt, path, method);
}

function send(opt, path, method) {
  return http(opt).then(function (resp) {
    var status = (resp && (resp.statusCode || resp.status)) || 0;
    var text = String((resp && resp.body) || "");
    log("→ " + method + " " + path + " HTTP " + status + " | " + safeBodySummary(text));

    if (status >= 400) {
      var httpErr = new Error("HTTP " + status + "（" + safeBodySummary(text) + "）");
      httpErr.code = status;
      throw httpErr;
    }

    var json = null;
    try {
      json = JSON.parse(text);
    } catch (e) {
      throw new Error("返回非JSON（HTTP " + status + "，" + safeBodySummary(text) + "）");
    }

    var code = firstValue(json, ["code", "status", "errcode", "errorCode", "retCode"]);
    if (code !== undefined && !isOkCode(code)) {
      var bizMsg = String(pickMessage(json) || "").slice(0, 60);
      var err = new Error("业务码 " + code + "：" + (bizMsg || safeBodySummary(text)));
      err.code = Number(code);
      throw err;
    }
    return json;
  });
}

function http(opt) {
  if (typeof $task !== "undefined" && $task.fetch) return $task.fetch(opt);
  return new Promise(function (resolve, reject) {
    var isGet = opt.method === "GET";
    var sender = isGet ? $httpClient.get : $httpClient.post;
    sender(opt, function (err, resp, body) {
      if (err) return reject(err);
      resolve({ statusCode: (resp && (resp.status || resp.statusCode)) || 0, body: body });
    });
  });
}

function maskPhone(m) {
  var s = String(m || "").trim();
  if (/^1\d{10}$/.test(s)) return s.substring(0, 3) + "****" + s.substring(7);
  return s;
}

// 会员资料：/fxh-bff/app/auth/getUserInfo 返回 name / nickName / mobile
function queryMember(headers) {
  return request("/fxh-bff/app/auth/getUserInfo", "GET", null, headers)
    .then(function (res) {
      var d = (res && res.data) || {};
      var name = String(d.name || "");
      var nick = String(d.nickName || "");
      var mobile = maskPhone(d.mobile);
      var label = name || nick || mobile || "未知";
      if (name && nick && nick !== name) label = name + "（" + nick + "）";
      log("会员：" + label + " ｜ 手机：" + (mobile || "-"));
      return { label: label, mobile: mobile };
    })
    .catch(function (e) {
      log("查会员失败 " + (e && (e.message || e)));
      return null;
    });
}

function getPoints(headers) {
  return request("/fxh-bff/app/membership/pointsSum", "GET", null, headers)
    .then(function (res) {
      var data = res && res.data ? res.data : res;
      var v = firstValue(data || {}, ["totalPoints", "points", "point", "totalPoint"]);
      if (v === undefined || v === null) return null;
      var n = Number(v);
      return isNaN(n) ? null : n;
    })
    .catch(function (e) {
      log("查积分失败 " + (e && (e.message || e)));
      return null;
    });
}

function isAlreadySigned(res) {
  var data = (res && res.data) || res || {};
  if (data.reachLimitTimes === true) return true;
  if (data.isSign === 1 || data.isSign === true) return true;
  if (data.signed === true || data.signStatus === 1) return true;
  var m = pickMessage(res) || "";
  return /已签|重复|已达上限|已经签到/.test(m);
}

function isOkCode(code) {
  var c = String(code);
  return c === "0" || c === "200" || c === "0000" || c === "success" || c === "true";
}


// 脱敏：响应体只报长度 / 字段名 / 业务码，绝不打印字段值（可能含昵称、积分、手机号、会员号）
// data 层单独再报一次 key 名，方便判断接口结构是否改版
function safeBodySummary(text) {
  var s = String(text || "");
  try {
    var j = JSON.parse(s);
    if (j && typeof j === "object") {
      var parts = ["长度 " + s.length, "字段 " + Object.keys(j).slice(0, 8).join(",")];
      var c = (j.code !== undefined ? j.code : (j.errorCode !== undefined ? j.errorCode : j.errcode));
      if (c !== undefined) parts.push("code=" + c);
      if (j.success !== undefined) parts.push("success=" + j.success);
      var inner = (j.data && typeof j.data === "object") ? j.data : null;
      if (inner) parts.push("data字段 " + Object.keys(inner).slice(0, 10).join(","));
      else if (j.data !== undefined) parts.push("data=" + (typeof j.data));
      return parts.join(" | ");
    }
  } catch (e) {}
  return "长度 " + s.length + "（非JSON）";
}

function pickMessage(res) {
  if (!res || typeof res !== "object") return "";
  return res.msg || res.message || res.msgCn || res.errorMsg || res.error || res.desc || "";
}

function firstValue(obj, keys) {
  var i;
  for (i = 0; i < keys.length; i++) {
    if (obj && obj[keys[i]] !== undefined && obj[keys[i]] !== null) return obj[keys[i]];
  }
  return undefined;
}

function pickHeader(headers, name) {
  if (!headers) return "";
  var lower = String(name).toLowerCase();
  var k;
  for (k in headers) {
    if (String(k).toLowerCase() === lower) return headers[k];
  }
  return "";
}

function sleep(ms) {
  return new Promise(function (resolve) {
    if (typeof setTimeout === "function") setTimeout(resolve, ms);
    else resolve();
  });
}

function log(s) {
  if (!DEBUG) return;
  try {
    console.log("[FXH] " + s);
  } catch (e) {}
}

function write(key, value) {
  try {
    if (typeof $prefs !== "undefined" && $prefs.setValueForKey) return $prefs.setValueForKey(value, key);
  } catch (e) {}
  try {
    if (typeof $persistentStore !== "undefined") return $persistentStore.write(value, key);
  } catch (e) {}
  return false;
}

function read(key) {
  try {
    if (typeof $prefs !== "undefined" && $prefs.valueForKey) return $prefs.valueForKey(key);
  } catch (e) {}
  try {
    if (typeof $persistentStore !== "undefined") return $persistentStore.read(key);
  } catch (e) {}
  return null;
}

function notify(title, sub, body) {
  try {
    $notify(String(title), String(sub), String(body));
  } catch (e) {}
}
