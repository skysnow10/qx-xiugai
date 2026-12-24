/*
@Name：奈雪
@Author：skysnow10
@Desc：抓 token（登录响应自动保存）+ 每日签到（ES5，纯 JS 实现 HMAC-SHA1）
@Version：1.0
------------------------------------------
怎么用：
1. 重写规则已并入 checkin/capture.conf，[task_local] 加下面这一行，hostname 里加 tm-api.pin-dao.cn, tm-web.pin-dao.cn
2. 打开一次奈雪小程序（首页/我的随便看看），脚本会自动把登录 token 存进本地
3. 之后每天 8:45 自动签到；token 失效会通知你，再打开一次小程序即可

[task_local]
45 8 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/naixue.js, tag=奈雪签到, enabled=true

[MITM]
hostname = tm-api.pin-dao.cn, tm-web.pin-dao.cn
------------------------------------------
说明：OPEN_ID / SIGN_SECRET 是奈雪小程序的固定应用常量（不是个人凭证），
签名字段 nonce/timestamp/openId/signature 每次请求现算。
*/
var TOKENS_KEY = "nxdc_tokens";
var NOTICE_KEY = "nxdc_notice_ts";
var MINI_APP_ID = "wxab7430e6e8b9a4ab";
var OPEN_ID = "QL6ZOftGzbziPlZwfiXM";
var SIGN_SECRET = "sArMTldQ9tqU19XIRDMWz7BO5WaeBnrezA";
var API_BASE = "https://tm-web.pin-dao.cn";
var DEBUG = true; // 日志常开便于排查：内容已脱敏（token 只留尾4+长度、响应体只打字段名和业务码），不含凭据原文
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36 MicroMessenger/7.0.20.1781(0x6700143B) NetType/WIFI MiniProgramEnv/Windows WindowsWechat/WMPF";

// ================= 入口分发 =================
if (typeof $response !== "undefined" && $response) {
  captureLogin();
} else if (typeof $request !== "undefined" && $request && $request.url) {
  captureHeader();
} else {
  runTask();
}

// ================= 一、抓 token =================
// 1) 登录响应里直接取 token（打开小程序就自动发生）
function captureLogin() {
  try {
    log("登录响应命中");
    var text = $response.body || "";
    var json = null;
    try {
      json = JSON.parse(text);
    } catch (e) {
      log("响应不是 JSON，跳过");
      return $done({});
    }
    var token = extractToken(json);
    if (token) {
      saveToken(token);
    } else {
      log("响应里没有 token，keys=" + Object.keys(json).join(",") + " len=" + String(text).length);
    }
  } catch (e) {
    log("抓登录异常 " + e);
  }
  return $done({});
}

// 2) 业务请求头里的 Bearer（兜底，登录响应漏了也能存）
function captureHeader() {
  try {
    var h = $request.headers || {};
    var auth = pickHeader(h, "authorization");
    log("业务请求命中 " + String($request.url).split("?")[0]);
    if (auth && /^Bearer\s+\S+/i.test(auth) && !/bearer\s+null/i.test(auth)) {
      saveToken(String(auth).replace(/^Bearer\s+/i, "").trim());
    }
  } catch (e) {
    log("抓请求头异常 " + e);
  }
  return $done({});
}

function saveToken(token) {
  if (!token || token === "null" || token.length < 10) return;
  var list = readTokens();
  var out = [{ token: token, ts: Date.now() }];
  var i;
  for (i = 0; i < list.length; i++) {
    if (list[i].token !== token) out.push(list[i]);
  }
  if (out.length > 5) out = out.slice(0, 5);
  write(TOKENS_KEY, JSON.stringify(out));
  log("已存 token " + mask(token) + "（本地共 " + out.length + " 个）");
  var last = Number(read(NOTICE_KEY) || 0);
  if (Date.now() - last > 60 * 1000) {
    write(NOTICE_KEY, String(Date.now()));
    notify("奈雪", "✅ 登录凭证已保存", "定时任务会自动签到（本机共 " + out.length + " 个账号）");
  }
}

function extractToken(data) {
  if (!data || typeof data !== "object") return "";
  var inner = data.data || {};
  var keys = ["token", "accessToken", "access_token", "authToken", "memberToken"];
  var i;
  for (i = 0; i < keys.length; i++) {
    var v = data[keys[i]] || inner[keys[i]];
    if (v && String(v) !== "null") return String(v);
  }
  return "";
}

// ================= 二、定时签到 =================
function runTask() {
  var list = readTokens();
  if (!list.length) {
    log("本地没有 token");
    notify("奈雪签到", "⚠️ 没有凭证", "请打开一次奈雪小程序，脚本会自动保存登录态");
    return $done();
  }
  log("共 " + list.length + " 个账号");
  var results = [];
  step(0);

  function step(i) {
    if (i >= list.length) return finish();
    var one = list[i];
    signOne(one.token, i + 1)
      .then(function (msg) {
        results.push(msg);
        step(i + 1);
      })
      .catch(function (e) {
        results.push("账号[" + (i + 1) + "] ❌ " + (e && (e.message || e)));
        step(i + 1);
      });
  }

  function finish() {
    var okCount = 0;
    var i;
    for (i = 0; i < results.length; i++) {
      if (results[i].indexOf("❌") < 0) okCount++;
    }
    var title = okCount === results.length ? "🎉 奈雪签到完成" : "奈雪签到（部分失败）";
    notify(title, okCount + "/" + results.length + " 成功", results.join("\n"));
    $done();
  }
}

function signOne(token, idx) {
  var tag = "账号[" + idx + "] ";
  var dateNow = chinaDate();
  return callApi("/user/sign/records", { signDate: dateNow.monthFirst, startDate: dateNow.today }, token)
    .then(function (rec) {
      if (Number(rec.code) !== 0) {
        var m = rec.message || rec.msg || ("字段 " + Object.keys(rec).join(","));
        if (isAuthError(m)) {
          var e = new Error("登录态失效（" + m + "），请打开一次奈雪小程序重新存 token");
          throw e;
        }
        throw new Error("查询签到失败：" + m);
      }
      var data = rec.data || {};
      if (data.status) {
        log(tag + "今日已签到，累计 " + (data.signCount === undefined ? "?" : data.signCount) + " 天");
        return tag + "✅ 今日已签到，累计 " + (data.signCount === undefined ? "?" : data.signCount) + " 天";
      }
      return callApi("/user/sign/save", { signDate: dateNow.today }, token).then(function (save) {
        var d = save.data || {};
        if (Number(save.code) === 0 && d.flag) {
          var n = d.signCount === undefined ? data.signCount : d.signCount;
          log(tag + "签到成功，累计 " + (n === undefined ? "?" : n) + " 天");
          return tag + "✅ 签到成功，累计 " + (n === undefined ? "?" : n) + " 天";
        }
        var msg = save.message || save.msg || ("字段 " + Object.keys(save).join(","));
        if (/已签|签到过|重复/.test(String(msg))) return tag + "✅ 今日已签到（" + msg + "）";
        throw new Error("签到失败：" + msg);
      });
    });
}

function callApi(path, extra, token) {
  var body = buildRequestData(extra);
  var opt = {
    url: API_BASE + path,
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": UA,
      "Authorization": "Bearer " + token,
      "Referer": API_BASE + "/",
      "Origin": API_BASE
    },
    body: JSON.stringify(body),
    timeout: 20000
  };
  return http(opt).then(function (resp) {
    var status = (resp && (resp.statusCode || resp.status)) || 0;
    var text = String((resp && (resp.body || resp.data)) || "");
    log("→ POST " + path + " HTTP " + status + " | " + safeBodySummary(text));
    if (!text) throw new Error("空响应（HTTP " + status + "）");
    var json = null;
    try {
      json = JSON.parse(text);
    } catch (e) {
      throw new Error("返回非 JSON（HTTP " + status + "，" + safeBodySummary(text) + "）");
    }
    if (status >= 400) throw new Error("HTTP " + status + "：" + (json.message || safeBodySummary(text)));
    return json;
  });
}

function isAuthError(msg) {
  return /token|登录|未登录|授权|失效|鉴权|401|403/i.test(String(msg || ""));
}

// ================= 三、请求体构造 + 签名 =================
function buildRequestData(extra) {
  var nonce = randDigits(6);
  var timestamp = Math.floor(Date.now() / 1000);
  var signature = hmacSha1Base64(SIGN_SECRET, "nonce=" + nonce + "&openId=" + OPEN_ID + "&timestamp=" + timestamp);
  var common = {
    platform: "wxapp",
    version: "6.0.42",
    imei: "",
    osn: "microsoft",
    sv: "Windows 10 x64",
    lat: "",
    lng: "",
    lang: "zh_CN",
    currency: "CNY",
    timeZone: "",
    nonce: Number(nonce),
    openId: OPEN_ID,
    timestamp: timestamp,
    signature: signature
  };
  var params = {
    businessType: 1,
    brand: 26000252,
    tenantId: 1,
    channel: 2,
    stallType: null,
    storeId: "",
    storeType: "",
    cityId: ""
  };
  var k;
  if (extra) for (k in extra) params[k] = extra[k];
  return { common: common, params: params };
}

function chinaDate() {
  var d = new Date(Date.now() + 8 * 3600 * 1000);
  var y = d.getUTCFullYear();
  var m = pad2(d.getUTCMonth() + 1);
  var day = pad2(d.getUTCDate());
  return { today: y + "-" + m + "-" + day, monthFirst: y + "-" + m + "-01" };
}

function pad2(n) {
  return n < 10 ? "0" + n : String(n);
}

function randDigits(n) {
  var s = "";
  var i;
  for (i = 0; i < n; i++) s += String(Math.floor(Math.random() * 10));
  return s;
}

// ---------- HMAC-SHA1（纯 JS，QX 没有 crypto 库） ----------
function hmacSha1Base64(key, msg) {
  var k = utf8Bytes(key);
  var m = utf8Bytes(msg);
  if (k.length > 64) k = sha1Bytes(k);
  var ipad = [];
  var opad = [];
  var i;
  for (i = 0; i < 64; i++) {
    var b = i < k.length ? k[i] : 0;
    ipad.push(b ^ 0x36);
    opad.push(b ^ 0x5c);
  }
  var inner = sha1Bytes(ipad.concat(m));
  return base64(sha1Bytes(opad.concat(inner)));
}

function utf8Bytes(str) {
  var s = unescape(encodeURIComponent(String(str)));
  var out = [];
  var i;
  for (i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 0xff);
  return out;
}

function sha1Bytes(bytes) {
  var l = bytes.length;
  var withOne = bytes.slice(0);
  withOne.push(0x80);
  while (withOne.length % 64 !== 56) withOne.push(0);
  var bitLenHi = Math.floor(l / 536870912);
  var bitLenLo = (l * 8) >>> 0;
  withOne.push((bitLenHi >>> 24) & 0xff, (bitLenHi >>> 16) & 0xff, (bitLenHi >>> 8) & 0xff, bitLenHi & 0xff);
  withOne.push((bitLenLo >>> 24) & 0xff, (bitLenLo >>> 16) & 0xff, (bitLenLo >>> 8) & 0xff, bitLenLo & 0xff);
  var h0 = 0x67452301;
  var h1 = 0xefcdab89;
  var h2 = 0x98badcfe;
  var h3 = 0x10325476;
  var h4 = 0xc3d2e1f0;
  var w = new Array(80);
  var i;
  for (i = 0; i < withOne.length; i += 64) {
    var j;
    for (j = 0; j < 16; j++) {
      w[j] = (withOne[i + j * 4] << 24) | (withOne[i + j * 4 + 1] << 16) | (withOne[i + j * 4 + 2] << 8) | withOne[i + j * 4 + 3];
    }
    for (j = 16; j < 80; j++) {
      w[j] = rotl(w[j - 3] ^ w[j - 8] ^ w[j - 14] ^ w[j - 16], 1);
    }
    var a = h0;
    var b2 = h1;
    var c = h2;
    var d = h3;
    var e = h4;
    for (j = 0; j < 80; j++) {
      var f;
      var kk;
      if (j < 20) {
        f = (b2 & c) | (~b2 & d);
        kk = 0x5a827999;
      } else if (j < 40) {
        f = b2 ^ c ^ d;
        kk = 0x6ed9eba1;
      } else if (j < 60) {
        f = (b2 & c) | (b2 & d) | (c & d);
        kk = 0x8f1bbcdc;
      } else {
        f = b2 ^ c ^ d;
        kk = 0xca62c1d6;
      }
      var t = (rotl(a, 5) + f + e + kk + w[j]) | 0;
      e = d;
      d = c;
      c = rotl(b2, 30);
      b2 = a;
      a = t;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b2) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
  }
  return wordToBytes([h0, h1, h2, h3, h4]);
}

function rotl(n, s) {
  return ((n << s) | (n >>> (32 - s))) & 0xffffffff;
}

function wordToBytes(words) {
  var out = [];
  var i;
  for (i = 0; i < words.length; i++) {
    var w = words[i];
    out.push((w >>> 24) & 0xff, (w >>> 16) & 0xff, (w >>> 8) & 0xff, w & 0xff);
  }
  return out;
}

function base64(bytes) {
  var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var out = "";
  var i;
  for (i = 0; i < bytes.length; i += 3) {
    var b1 = bytes[i];
    var b2 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    var b3 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += chars.charAt(b1 >> 2);
    out += chars.charAt(((b1 & 3) << 4) | (b2 >> 4));
    out += i + 1 < bytes.length ? chars.charAt(((b2 & 15) << 2) | (b3 >> 6)) : "=";
    out += i + 2 < bytes.length ? chars.charAt(b3 & 63) : "=";
  }
  return out;
}

// ================= 四、基础能力 =================
function http(opt) {
  if (typeof $task !== "undefined" && $task.fetch) return $task.fetch(opt);
  return new Promise(function (resolve, reject) {
    var method = String(opt.method || "GET").toUpperCase();
    var sender = method === "GET" ? $httpClient.get : $httpClient.post;
    sender(opt, function (err, resp, body) {
      if (err) return reject(err);
      resolve({ statusCode: (resp && (resp.status || resp.statusCode)) || 0, body: body });
    });
  });
}

function readTokens() {
  var raw = read(TOKENS_KEY);
  if (!raw) return [];
  var list = null;
  try {
    list = JSON.parse(raw);
  } catch (e) {
    return [];
  }
  return list instanceof Array ? list : [];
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

// 备用：需要截断原文时用（当前脱敏流程已不调用，保留避免以后重写）
function short(v, n) {
  var t = typeof v === "string" ? v : JSON.stringify(v);
  if (!t) return "";
  return t.length > n ? t.slice(0, n) + "..." : t;
}

// 脱敏：只留尾 4 位 + 长度。奈雪是多账号（新 token 会挤到账号[1]、旧号编号后移），
// 只打长度分不清是谁，尾 4 位既能对上人，又不足以复用
function mask(v) {
  var s = String(v === undefined || v === null ? "" : v);
  if (!s) return "无";
  if (s.length <= 4) return "***（" + s.length + " 位）";
  return "***" + s.slice(-4) + "（" + s.length + " 位）";
}

// 脱敏：响应体只报长度 / 字段名 / 业务码，绝不打印字段值（可能含昵称、手机号、签到天数等）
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

function log(s) {
  if (!DEBUG) return;
  try {
    console.log("[NXDC] " + s);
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
