/*
@Name：一汽丰田丰享汇
@Author：skysnow10
@Desc：抓凭证 + 每日签到 二合一（对齐 GQSH 架构）
[rewrite_local]
^https:\/\/fxh\.ftms\.com\.cn\/fxh-bff\/app\/(membership|wx\/scx)\/ url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/fengxianghui.js
[task_local]
28 8 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/fengxianghui.js, tag=丰享汇签到, enabled=true
[MITM]
hostname = fxh.ftms.com.cn
*/

// ============ 常量区 ============
const HOST = "https://fxh.ftms.com.cn";
const AUTH_KEY = "fxh_auth_info";       // 凭证存储
const NOTICE_KEY = "fxh_notice_ts";     // 通知防抖时间戳
const NOTICE_GAP = 60 * 1000;           // 60秒内不重复弹通知
const DEFAULT_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.47(0x18002f2c) NetType/WIFI";

// 注意：这里不要写成 const $ = new Env()
// QX 里 $ 是全局对象（$request / $prefs / $notify / $task），一旦遮蔽，$task、$prefs 全部拿不到
const env = new Env("丰享汇签到");

// ============ 入口：两条分支 ============
if (typeof $request !== "undefined" && $request && $request.url) {
  // rewrite 抓凭证：同步执行，绝对不能 await，否则 $done 被推迟，小程序请求会挂起转圈
  captureHeaders();
} else {
  // task_local 定时任务：允许 async
  runTask();
}

// ============ 一、抓凭证分支（纯同步） ============
function captureHeaders() {
  try {
    const h = $request.headers || {};
    const auth = pickHeader(h, "authorization");
    if (!auth) return; // 没带鉴权就没必要存

    const data = {
      authorization: auth,
      ua: pickHeader(h, "user-agent"),
      referer: pickHeader(h, "referer"),
      cookie: pickHeader(h, "cookie"),
      updateTime: Date.now()
    };
    env.setdata(JSON.stringify(data), AUTH_KEY);

    // 通知防抖，避免小程序频繁刷新时疯狂弹窗
    const last = Number(env.getdata(NOTICE_KEY) || 0);
    if (Date.now() - last > NOTICE_GAP) {
      env.setdata(String(Date.now()), NOTICE_KEY);
      env.notify("丰享汇", "✅ 登录凭证已保存", "定时任务会自动签到");
    }
  } catch (e) {
    // 抓包环节出任何错都不能影响小程序本身
  } finally {
    $done({});
  }
}

// ============ 二、定时任务分支 ============
async function runTask() {
  try {
    const auth = readAuth();
    const headers = buildHeaders(auth);

    // 1. 签到前积分（失败不影响主流程）
    const before = await getPoints(headers);

    // 2. 发起签到：空 body {} 即可，不需要 customerid
    const signRes = await request("/fxh-bff/app/membership/signIn", "POST", {}, headers);
    const already = isAlreadySigned(signRes);

    // 3. 稍等再查一次积分，算本次收益
    await sleep(800);
    const after = await getPoints(headers);
    const gain = (before !== null && after !== null) ? after - before : null;

    const detail = [];
    detail.push(already ? "今日已签到（重复执行）" : "签到成功");
    if (after !== null) detail.push("当前积分 " + after);
    if (gain !== null && gain > 0) detail.push("本次 +" + gain);

    env.notify("丰享汇签到", already ? "✅ 已完成" : "🎉 签到成功", detail.join(" ｜ "));
  } catch (e) {
    const msg = String((e && (e.message || e.msg)) || e || "未知错误");
    const authFail = e && (e.code === 401 || e.code === 403 || /token|登录|授权|auth/i.test(msg));
    env.notify(
      "丰享汇签到失败",
      authFail ? "凭证已失效" : "运行异常",
      authFail ? "打开丰享汇小程序会员页，重新抓一次凭证" : msg
    );
  } finally {
    $done();
  }
}

// ============ 三、基础能力 ============

// 读取本地凭证
function readAuth() {
  const raw = env.getdata(AUTH_KEY);
  if (!raw) {
    const err = new Error("本地没有凭证，请先打开丰享汇小程序会员页抓一次");
    err.code = 401;
    throw err;
  }
  try {
    const auth = JSON.parse(raw);
    if (!auth || !auth.authorization) throw new Error("empty");
    return auth;
  } catch (e) {
    const err = new Error("本地凭证损坏，请重新打开小程序抓取");
    err.code = 401;
    throw err;
  }
}

// 组装请求头，尽量还原小程序真实环境，降低风控
function buildHeaders(auth) {
  const h = {
    "Authorization": auth.authorization,
    "Accept": "application/json, text/plain, */*",
    "Content-Type": "application/json",
    "User-Agent": auth.ua || DEFAULT_UA
  };
  if (auth.referer) h["Referer"] = auth.referer;
  if (auth.cookie) h["Cookie"] = auth.cookie;
  return h;
}

// 统一请求：QX 原生 $task.fetch，不用自己包 Promise
async function request(path, method, body, headers) {
  const opt = {
    url: HOST + path,
    method: method,
    headers: headers,
    timeout: 15000
  };
  if (method !== "GET" && method !== "HEAD") {
    opt.body = JSON.stringify(body || {});
  }

  const resp = await $task.fetch(opt);
  const status = resp.statusCode || resp.status;
  let json;
  try {
    json = JSON.parse(resp.body);
  } catch (e) {
    throw new Error("接口返回非 JSON（HTTP " + status + "）");
  }

  const code = firstDefined(json, ["code", "status", "errcode", "errorCode"]);
  if (code !== undefined && !isOkCode(code)) {
    const err = new Error(pickMessage(json) || ("业务码 " + code));
    err.code = Number(code);
    throw err;
  }
  return json;
}

// 查积分
async function getPoints(headers) {
  try {
    const res = await request("/fxh-bff/app/membership/pointsSum", "GET", null, headers);
    const data = res && res.data ? res.data : res;
    const v = firstDefined(data || {}, ["totalPoints", "points", "point", "totalPoint"]);
    return v === undefined || v === null ? null : Number(v);
  } catch (e) {
    return null;
  }
}

// 判断今日是否已签到（兼容多种返回写法）
function isAlreadySigned(res) {
  const data = (res && res.data) || res || {};
  if (data.reachLimitTimes === true) return true;
  if (data.isSign === 1 || data.isSign === true || data.signed === true || data.signStatus === 1) return true;
  const msg = pickMessage(res) || "";
  return /已签|重复|已达上限|已经签到/.test(msg);
}

function isOkCode(code) {
  const c = String(code);
  return c === "0" || c === "200" || c === "0000" || c === "success";
}

function pickMessage(res) {
  if (!res || typeof res !== "object") return "";
  return res.msg || res.message || res.msgCn || res.errorMsg || res.error || "";
}

function firstDefined(obj, keys) {
  for (let i = 0; i < keys.length; i++) {
    if (obj && obj[keys[i]] !== undefined && obj[keys[i]] !== null) return obj[keys[i]];
  }
  return undefined;
}

// 大小写不敏感取 header
function pickHeader(headers, name) {
  if (!headers) return "";
  const lower = name.toLowerCase();
  for (const k in headers) {
    if (String(k).toLowerCase() === lower) return headers[k];
  }
  return "";
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

// QX 简易 Env，只做 API 隔离，不碰全局 $
function Env(name) {
  this.name = name;
  this.notify = function (title, sub, body) {
    $notify(String(title), String(sub), String(body));
  };
  this.getdata = function (key) {
    return $prefs.valueForKey(key);
  };
  this.setdata = function (value, key) {
    return $prefs.setValueForKey(value, key);
  };
}
