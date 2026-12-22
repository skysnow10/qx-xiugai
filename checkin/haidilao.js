/*
 * 海底捞 签到 + 碎片查询（QuantumultX）
 * 仓库: https://github.com/skysnow10/qx-xiugai
 * 路径: checkin/haidilao.js
 *
 * ===== QX 配置（三块都要加）=====
 * [rewrite_local]
 * ^https:\/\/superapp-public\.kiwa-tech\.com\/ url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/haidilao.js
 *
 * [task_local]
 * 30 8 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/haidilao.js, tag=海底捞签到, enabled=true
 *
 * [MITM]
 * hostname = superapp-public.kiwa-tech.com
 *
 * ===== 用法 =====
 * 1. 打开海底捞小程序或 App，进一下会员/捞币页面，QX 会自动抓到 _haidilao_app_token 并保存
 * 2. 收到「凭证已保存」通知后，进 task_local 手动跑一次
 * 3. 之后每天 8:30 自动签到
 */

var HOST = "https://superapp-public.kiwa-tech.com";
var PREFS_TOKEN = "hdl_auth_info";
var DEBUG = true;
var DEFAULT_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.31(0x18001e31) NetType/WIFI Language/zh_CN miniProgram";

function log(msg) {
  if (DEBUG) {
    console.log("[HDL] " + msg);
  }
}

function getHeader(headers, name) {
  if (!headers) {
    return "";
  }
  var keys = Object.keys(headers);
  var target = name.toLowerCase();
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === target) {
      return headers[keys[i]] || "";
    }
  }
  return "";
}

function shortJson(obj) {
  if (obj === null || obj === undefined) {
    return "无返回";
  }
  try {
    return JSON.stringify(obj).substring(0, 200);
  } catch (e) {
    return String(obj);
  }
}

function pickMsg(obj) {
  if (!obj) {
    return "无返回";
  }
  return obj.message || obj.msg || obj.errMsg || obj.errorMsg || obj.code || "未提供原因";
}

/* ==================== 抓包模式 ==================== */
function capture() {
  var headers = $request.headers || {};
  var token = getHeader(headers, "_haidilao_app_token");
  if (!token) {
    log("这次请求没带 token，跳过：" + ($request.url || ""));
    $done({});
    return;
  }

  var pf = getHeader(headers, "platformname");
  var ua = getHeader(headers, "user-agent");
  var low = String(ua).toLowerCase();
  if (!pf) {
    if (low.indexOf("miniprogram") >= 0 || low.indexOf("micromessenger") >= 0) {
      pf = "wechat";
    } else {
      pf = "app";
    }
  }

  var oldJson = $prefs.valueForKey(PREFS_TOKEN);
  var oldToken = "";
  if (oldJson) {
    try {
      var o = JSON.parse(oldJson);
      oldToken = o.token || "";
    } catch (e) {}
  }

  var info = {
    token: token,
    platformname: pf,
    ua: ua || DEFAULT_UA,
    updateTime: Date.now()
  };
  $prefs.setValueForKey(JSON.stringify(info), PREFS_TOKEN);
  log("凭证已保存 platformname=" + pf + " token长度=" + token.length);

  if (token !== oldToken) {
    $notify("海底捞", "✅ 凭证已保存", "定时任务可以自动签到了（platformname=" + pf + "）");
  }
  $done({});
}

/* ==================== 定时任务模式 ==================== */
function apiPost(path, body, info) {
  var headers = {
    "_haidilao_app_token": info.token,
    "platformname": info.platformname,
    "content-type": "application/json",
    "accept": "*/*",
    "accept-language": "zh-CN,zh;q=0.9",
    "appid": "15",
    "appname": "HDLMember",
    "appversion": "3.240.0",
    "user-agent": info.ua || DEFAULT_UA
  };
  var payload = JSON.stringify(body || {});
  log("→ POST " + path + " body=" + payload);
  return $task.fetch({
    url: HOST + path,
    method: "POST",
    headers: headers,
    body: payload
  }).then(function (resp) {
    var text = resp && resp.body ? String(resp.body) : "";
    log("← " + (resp ? resp.status : "无状态") + " " + text.substring(0, 300));
    var json = null;
    try {
      json = JSON.parse(text);
    } catch (e) {}
    return json;
  }, function (err) {
    log("✗ 请求失败 " + path + "：" + pickMsg(err));
    return null;
  });
}

function finish(title, body) {
  log("结束：" + title + " | " + body);
  $notify("海底捞签到", title, body);
  $done();
}

function runTask() {
  var raw = $prefs.valueForKey(PREFS_TOKEN);
  if (!raw) {
    finish("没有凭证", "先打开海底捞小程序或 App 进会员页，让 QX 抓一次 token");
    return;
  }

  var info = null;
  try {
    info = JSON.parse(raw);
  } catch (e) {}
  if (!info || !info.token) {
    finish("凭证格式异常", "在 QX 里删掉 hdl_auth_info 这条数据后重新抓一次");
    return;
  }

  var source = info.platformname === "wechat" ? "MiniApp" : "APP";
  log("使用凭证 platformname=" + info.platformname + " signinSource=" + source);

  apiPost("/activity/wxapp/signin/signin", { signinSource: source }, info).then(function (sign) {
    var signResult;
    if (sign && sign.success === true) {
      signResult = "签到成功";
    } else if (sign && sign.success === false) {
      signResult = "签到未成功：" + pickMsg(sign);
    } else {
      signResult = "签到返回异常：" + shortJson(sign);
    }
    log("签到结果：" + signResult);

    return apiPost("/activity/wxapp/signin/queryFragment", {}, info).then(function (q) {
      var fragText;
      if (q && q.success === true && q.data) {
        fragText = "本期碎片 " + q.data.total + " 个，过期日 " + q.data.expireDate;
      } else {
        fragText = "碎片查询异常：" + shortJson(q);
      }
      log("碎片：" + fragText);
      finish(signResult, fragText);
    });
  });
}

/* ==================== 入口 ==================== */
if (typeof $request !== "undefined") {
  capture();
} else {
  if (typeof $task !== "undefined" && typeof $task.fetch === "function") {
    runTask();
  } else {
    log("当前环境不是 QuantumultX，脚本没做事");
    $done();
  }
}
