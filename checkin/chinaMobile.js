/*
 * 中国移动 APP 每日签到（QuantumultX）
 * 仓库: https://github.com/skysnow10/qx-xiugai
 * 路径: checkin/chinaMobile.js
 *
 * ===== QX 配置 =====
 * [rewrite_local]（或用 checkin/chinaMobile.conf 挂 rewrite_remote）
 * ^https:\/\/wx\.10086\.cn\/ url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/chinaMobile.js
 *
 * [task_local]
 * 30 7 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/chinaMobile.js, tag=中国移动签到, enabled=true
 *
 * [MITM]
 * hostname = wx.10086.cn
 *
 * ===== 说明 =====
 * 青龙版只要 Cookie 里的 QWHD_SESSION_TOKEN，没有签名、没有 wx_server。
 * 这里改成抓包复用：你打开中国移动的活动页（或 APP 里的签到页），QX 把 QWHD_SESSION_TOKEN
 * 和那页的 Referer 一起存下来，定时任务用它调 domark 接口签到。
 *
 * 注意：Referer 里带着活动号/渠道号，必须和 token 配对使用。
 * 多账号时每个账号单独保存自己的 Referer，不能共用一份（否则会「访问渠道未开放」）。
 */

var PREFS_AUTH = "cmcc_auth_info";
var DEBUG = true;

var API_URL = "https://wx.10086.cn/qwhdhub/api/mark/mark31/domark";
var UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_7_15 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.0.9/CMCCIT";
var ACCOUNT_GAP = 1500;

function log(msg) {
  if (DEBUG) {
    console.log("[CMCC] " + msg);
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

function short(v, max) {
  max = max || 220;
  if (v === undefined || v === null) {
    return "";
  }
  var t = typeof v === "string" ? v : JSON.stringify(v);
  return t.length > max ? t.substring(0, max) + "..." : t;
}

function todayStr() {
  var d = new Date();
  var y = d.getFullYear();
  var m = d.getMonth() + 1;
  var day = d.getDate();
  return "" + y + (m < 10 ? "0" + m : m) + (day < 10 ? "0" + day : day);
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

/* 统一成 accounts 结构；兼容老版本的 tokens 数组 */
function getAccounts(auth) {
  if (auth && auth.accounts && auth.accounts.length) {
    return auth.accounts;
  }
  var list = [];
  if (auth && auth.tokens && auth.tokens.length) {
    for (var i = 0; i < auth.tokens.length; i++) {
      list.push({ token: auth.tokens[i], referer: auth.referer || "", ua: auth.ua || "" });
    }
  }
  return list;
}

function doSign(acc) {
  var headers = {
    "User-Agent": acc.ua || UA,
    "x-requested-with": "XMLHttpRequest",
    "Content-Type": "application/json;charset=UTF-8",
    "Accept": "*/*",
    "Accept-Language": "zh-CN,zh-Hans;q=0.9",
    "Origin": "https://wx.10086.cn",
    "Referer": acc.referer || "https://wx.10086.cn/qwhdhub/qwhdmark/1021122301",
    "login-check": "1",
    "Sec-Fetch-Site": "same-origin",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Dest": "empty",
    "Cookie": "QWHD_SESSION_TOKEN=" + acc.token
  };
  var opt = {
    url: API_URL,
    method: "POST",
    headers: headers,
    body: JSON.stringify({ date: todayStr() })
  };
  log("POST domark date=" + todayStr() + " referer=" + short(acc.referer || "（无）", 70));
  return $task.fetch(opt).then(function (resp) {
    var text = resp && resp.body ? String(resp.body) : "";
    var st = resp ? (typeof resp.statusCode !== "undefined" ? resp.statusCode : resp.status) : "无状态";
    log("← " + st + " " + short(text, 200));
    var json = null;
    try {
      json = JSON.parse(text);
    } catch (e) {}
    return { status: st, json: json, text: text };
  }, function (err) {
    log("✗ 请求失败：" + (err && err.error ? err.error : ""));
    return { status: 0, json: null, text: "" };
  });
}

function judge(r) {
  var d = r.json || {};
  var code = String(d.code || "");
  var msg = String(d.msg || d.message || "");
  var status = String(d.status || "");
  if (code === "SUCCESS" || code === "success" || code === "0") {
    // code=SUCCESS 只代表打卡动作被接收；status=PRIZE_NO_CONFIG 表示该活动当天没配奖品
    if (status === "PRIZE_NO_CONFIG" || /未配置/.test(msg)) {
      return { kind: "ok", msg: "已打卡（该活动今日未配置奖品，不算失败）" };
    }
    return { kind: "ok", msg: msg || "签到成功" };
  }
  if (/已签|重复|已经签|今天.*签过/.test(msg)) {
    return { kind: "signed", msg: msg };
  }
  // 返回 HTML「访问渠道未开放」：Referer 的活动号/渠道号和这个 token 不配对
  if (/访问渠道未开放/.test(r.text)) {
    return { kind: "channel", msg: "渠道校验未通过（Referer 与 token 不配对，需重抓该账号）" };
  }
  if (status === "NET_ERROR" || /网络异常/.test(msg)) {
    return { kind: "net", msg: msg || "网络异常" };
  }
  if (r.status === 401 || r.status === 403 || /登录|失效|过期|未登录|会话|session/i.test(r.text)) {
    return { kind: "auth", msg: msg || "HTTP " + r.status };
  }
  return { kind: "fail", msg: (msg || "HTTP " + r.status) + (/^\s*$/.test(msg) ? " " + short(r.text.replace(/\s+/g, " "), 100) : "") };
}

function finish(title, body) {
  log("结束：" + title + " | " + body);
  $notify("中国移动签到", title, body);
  $done();
}

/* 网络异常自动重试一次；其余直接返回结果 */
function signWithRetry(acc, cb) {
  doSign(acc).then(function (r) {
    var res = judge(r);
    if (res.kind === "net") {
      log("网络异常，1.5 秒后重试一次");
      setTimeout(function () {
        doSign(acc).then(function (r2) {
          cb(judge(r2));
        });
      }, 1500);
      return;
    }
    cb(res);
  });
}

function runTask() {
  var raw = $prefs.valueForKey(PREFS_AUTH);
  var auth = null;
  if (raw) {
    try {
      auth = JSON.parse(raw);
    } catch (e) {}
  }
  var accounts = getAccounts(auth);
  if (!accounts.length) {
    finish("没有凭证", "先打开中国移动活动页/签到页，让 QX 抓一次 QWHD_SESSION_TOKEN");
    return;
  }
  log("共 " + accounts.length + " 个账号");

  var lines = [];
  var dead = [];
  var idx = 0;

  function next() {
    if (idx >= accounts.length) {
      var keep = accounts.filter(function (a) {
        return dead.indexOf(a.token) < 0;
      });
      auth = auth || {};
      auth.accounts = keep;
      delete auth.tokens;
      delete auth.referer;
      delete auth.ua;
      $prefs.setValueForKey(JSON.stringify(auth), PREFS_AUTH);

      var okCount = lines.filter(function (l) {
        return l.indexOf("✅") === 0;
      }).length;
      finish(okCount === accounts.length ? "全部完成" : "部分异常", lines.join("\n"));
      return;
    }
    var acc = accounts[idx++];
    signWithRetry(acc, function (res) {
      log("账号" + idx + " → " + res.kind + " " + res.msg);
      lines.push((res.kind === "ok" || res.kind === "signed" ? "✅ " : "❌ ") + "账号" + idx + "：" + res.msg);
      if (res.kind === "auth") {
        dead.push(acc.token);
      }
      setTimeout(next, idx < accounts.length ? ACCOUNT_GAP : 10);
    });
  }
  next();
}

/* ==================== 抓包模式 ==================== */
function capture() {
  var headers = $request.headers || {};
  var url = String($request.url || "");
  var cookieText = getHeader(headers, "cookie");
  var parsed = parseCookie(cookieText);
  var token = parsed["QWHD_SESSION_TOKEN"] || "";

  if (!token) {
    log("这次请求没带 QWHD_SESSION_TOKEN，跳过：" + url.replace(/\?.*$/, ""));
    $done({});
    return;
  }

  var prev = $prefs.valueForKey(PREFS_AUTH);
  var auth = {};
  if (prev) {
    try {
      auth = JSON.parse(prev) || {};
    } catch (e) {
      auth = {};
    }
  }
  var accounts = getAccounts(auth);

  var acc = null;
  for (var i = 0; i < accounts.length; i++) {
    if (accounts[i].token === token) {
      acc = accounts[i];
    }
  }
  var isNew = !acc;
  if (isNew) {
    acc = { token: token };
    accounts.push(acc);
  }

  var ua = getHeader(headers, "user-agent");
  if (ua) {
    acc.ua = ua;
  }
  var referer = getHeader(headers, "referer");
  if (referer && /10086\.cn/.test(referer)) {
    acc.referer = referer;
  }
  acc.updateTime = Date.now();

  auth.accounts = accounts;
  delete auth.tokens;
  delete auth.referer;
  delete auth.ua;
  $prefs.setValueForKey(JSON.stringify(auth), PREFS_AUTH);
  log("账号" + accounts.length + " token=" + mask(token) + (isNew ? "（新增）" : "（更新）") + " referer=" + short(acc.referer || "", 60));
  if (isNew) {
    $notify("中国移动", "✅ 凭证已保存", "共 " + accounts.length + " 个账号，定时任务可以自动签到了");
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
