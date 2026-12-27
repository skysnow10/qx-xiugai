/*
 * 塔斯汀 每日签到（QuantumultX）
 * 仓库: https://github.com/skysnow10/qx-xiugai
 * 路径: checkin/tasiting.js
 *
 * ===== QX 配置 =====
 * [rewrite_local]（或用 checkin/capture.conf 挂 rewrite_remote）
 * ^https:\/\/sss-web\.tastientech\.com\/api\/ url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/tasiting.js
 *
 * [task_local]
 * 30 8 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/tasiting.js, tag=塔斯汀签到, enabled=true
 *
 * [MITM]
 * hostname = sss-web.tastientech.com
 *
 * ===== 说明 =====
 * 原青龙脚本只要一个 user-token（小程序请求头里那一串），没有签名也没有 wx_server，
 * 所以这里结构最简单：打开塔斯汀小程序随便点点，QX 把 user-token 抓下来，定时任务直接复用。
 * 抓包时如果出现新的 token（多账号），会追加保存，任务里逐个签到。
 *
 * ===== 去重规则 =====
 * 1) 抓包阶段按 user-token 字符串判重，同一个 token 不会存两遍；
 * 2) 任务阶段再按手机号判重：同一手机号只签一次，重复的 token 直接从本地清掉。
 *    原因是塔斯汀的 token 会刷新（重进小程序就换一串），同一个账号会表现为多个 token，
 *    只按 token 判重就会出现“两个账号、同一手机号、重复通知”。
 */

var PREFS_AUTH = "tst_auth_info";
var DEBUG = true;
var MAX_ACCOUNTS = 8;

var API_BASE = "https://sss-web.tastientech.com/api";
var EP_MEMBER = "/intelligence/member/getMemberDetail";
var EP_BANNER = "/minic/shop/intelligence/banner/c/list";
var EP_SIGN_INFO = "/sign/member/signInfoV2";
var EP_SIGN = "/sign/member/signV2/sign";

var APP_VERSION = "3.63.1";
var CHANNEL = "1";
var UA_MP = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.31(0x18001e31) NetType/WIFI Language/zh_CN miniProgram";

function log(msg) {
  if (DEBUG) {
    console.log("[TST] " + msg);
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
  max = max || 260;
  if (v === undefined || v === null) {
    return "";
  }
  var t = typeof v === "string" ? v : JSON.stringify(v);
  return t.length > max ? t.substring(0, max) + "..." : t;
}

function isOk(json) {
  if (!json) {
    return false;
  }
  return String(json.code) === "200";
}

function req(method, apiPath, token, body, auth) {
  var headers = {
    "user-token": token,
    "version": (auth && auth.version) || APP_VERSION,
    "channel": (auth && auth.channel) || CHANNEL,
    "User-Agent": (auth && auth.ua) || UA_MP,
    "Accept": "*/*",
    "Content-Type": "application/json",
    "Accept-Language": "zh-CN,zh;q=0.9"
  };
  var opt = { url: API_BASE + apiPath, method: method, headers: headers };
  if (method !== "GET") {
    opt.body = JSON.stringify(body || {});
  }
  log(method + " " + apiPath);
  return $task.fetch(opt).then(function (resp) {
    var text = resp && resp.body ? String(resp.body) : "";
    var st = resp ? (typeof resp.statusCode !== "undefined" ? resp.statusCode : resp.status) : "无状态";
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

/* ==================== 单账号签到 ==================== */
function signOne(token, auth, seenPhones, seq) {
  var out = { token: token, phone: "", result: "", ok: false, dead: false, dup: false, dupOf: 0 };
  return req("GET", EP_MEMBER, token, null, auth).then(function (r) {
    if (!isOk(r.json)) {
      var txt = String(r.text || "");
      if (r.status === 401 || r.status === 403 || /登录|失效|过期|未授权|token/i.test(txt)) {
        out.dead = true;
        out.result = "user-token 失效";
      } else {
        out.result = "查会员失败：" + short(txt, 150);
      }
      return out;
    }
    var info = r.json.result || {};
    out.phone = info.phone || "";
    log("手机号 " + mask(out.phone));

    if (out.phone && seenPhones && seenPhones[out.phone]) {
      out.dup = true;
      out.dupOf = seenPhones[out.phone];
      out.result = "同手机号已在账号" + out.dupOf + "处理过";
      log("同手机号已在账号" + out.dupOf + "处理过，本账号跳过");
      return out;
    }
    if (out.phone) {
      seenPhones[out.phone] = seq;
    }

    return req("POST", EP_BANNER, token, { shopId: "", birthday: "", gender: 0, nickName: "", phone: "" }, auth).then(function (b) {
      var list = (b.json && b.json.result) || [];
      var activityId = "";
      if (Object.prototype.toString.call(list) === "[object Array]") {
        for (var i = 0; i < list.length; i++) {
          var item = list[i] || {};
          if (String(item.jumpCode) === "SIGN") {
            try {
              var para = JSON.parse(item.jumpPara || "{}");
              activityId = para.activityId || "";
            } catch (e) {}
          }
        }
      }
      if (!activityId) {
        out.result = "banner 里没找到签到活动";
        return out;
      }
      log("活动ID " + activityId);

      return req("POST", EP_SIGN_INFO, token, { activityId: activityId }, auth).then(function (s) {
        var smi = (s.json && s.json.result && s.json.result.signMemberInfo) || {};
        if (isOk(s.json) && smi.todaySign === true) {
          out.ok = true;
          out.result = "今日已签到" + (out.phone ? "（" + mask(out.phone) + "）" : "");
          return out;
        }
        return req("POST", EP_SIGN, token, { activityId: activityId, memberName: "", memberPhone: out.phone }, auth).then(function (g) {
          if (isOk(g.json)) {
            out.ok = true;
            out.result = "签到成功" + (out.phone ? "（" + mask(out.phone) + "）" : "");
            return out;
          }
          var mtxt = String((g.json && (g.json.message || g.json.msg)) || g.text || "");
          if (/已签|重复|已经签到/.test(mtxt)) {
            out.ok = true;
            out.result = "今日已签到" + (out.phone ? "（" + mask(out.phone) + "）" : "");
            return out;
          }
          out.result = "签到失败：" + short(mtxt, 150);
          return out;
        });
      });
    });
  });
}

function finish(title, body) {
  log("结束：" + title + " | " + body);
  $notify("塔斯汀签到", title, body);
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
  var tokens = (auth && auth.tokens) || [];
  if (!tokens.length) {
    finish("没有凭证", "先打开塔斯汀小程序点两下，让 QX 抓一次 user-token");
    return;
  }
  log("共 " + tokens.length + " 个账号");

  var lines = [];
  var deadTokens = [];
  var dupTokens = [];
  var seenPhones = {};
  var idx = 0;

  function saveTokens(removeList) {
    if (!removeList.length) {
      return;
    }
    auth.tokens = tokens.filter(function (t) {
      return removeList.indexOf(t) < 0;
    });
    $prefs.setValueForKey(JSON.stringify(auth), PREFS_AUTH);
    log("本地清理 " + removeList.length + " 个 token，剩 " + auth.tokens.length + " 个");
  }

  function next() {
    if (idx >= tokens.length) {
      saveTokens(deadTokens.concat(dupTokens));
      var okCount = lines.filter(function (l) {
        return l.indexOf("✅") === 0;
      }).length;
      var title;
      if (!lines.length) {
        title = "没有可签到账号";
      } else if (okCount === lines.length) {
        title = "全部完成";
      } else {
        title = "部分异常";
      }
      if (dupTokens.length) {
        title = title + "｜清理" + dupTokens.length + "个重复";
      }
      finish(title, lines.join("\n") || "重复账号已清理，下次只剩一个");
      return;
    }
    var token = tokens[idx++];
    signOne(token, auth, seenPhones, idx).then(function (res) {
      log("账号" + idx + " → " + res.result);
      if (res.dup) {
        dupTokens.push(token);
        next();
        return;
      }
      lines.push((res.ok ? "✅ " : "❌ ") + "账号" + idx + "：" + res.result);
      if (res.dead) {
        deadTokens.push(token);
      }
      next();
    });
  }
  next();
}

/* ==================== 抓包模式 ==================== */
function capture() {
  var headers = $request.headers || {};
  var url = String($request.url || "");
  var token = getHeader(headers, "user-token");
  if (!token) {
    log("这次请求没带 user-token，跳过：" + url.replace(/\?.*$/, ""));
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
  auth.tokens = auth.tokens || [];
  var ua = getHeader(headers, "user-agent");
  if (ua) {
    auth.ua = ua;
  }
  var ver = getHeader(headers, "version");
  if (ver) {
    auth.version = ver;
  }
  var ch = getHeader(headers, "channel");
  if (ch) {
    auth.channel = ch;
  }

  var isNew = auth.tokens.indexOf(token) < 0;
  if (isNew) {
    auth.tokens.push(token);
    if (auth.tokens.length > MAX_ACCOUNTS) {
      var dropped = auth.tokens.splice(0, auth.tokens.length - MAX_ACCOUNTS);
      log("账号超过 " + MAX_ACCOUNTS + " 个，丢弃最旧 " + dropped.length + " 个");
    }
  }
  auth.updateTime = Date.now();
  $prefs.setValueForKey(JSON.stringify(auth), PREFS_AUTH);
  log("user-token " + mask(token) + (isNew ? "（新增，共" + auth.tokens.length + "个）" : "（已存在）"));
  if (isNew) {
    $notify("塔斯汀", "✅ 凭证已保存", "共 " + auth.tokens.length + " 个，下次签到会自动按手机号去重");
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
