/*
@Name：一汽丰田丰享汇
@Author：skysnow10
@Desc：对标GQSH架构 | 抓取凭证+每日签到一体化脚本
[rewrite_local]
^https:\/\/fxh\.ftms\.com\.cn\/fxh-bff\/app\/wx\/scx\/(login|sign) url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/fengxianghui/fengxianghui.js
[task_local]
28 8 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/fengxianghui/fengxianghui.js, tag=丰享汇签到, enabled=true
[MITM]
hostname = fxh.ftms.com.cn
*/
const STORE_KEY = "fxh_auth_info";
const $ = new Env("丰享汇签到");

!(async function fxhMain() {
  if (typeof $request !== "undefined" && $request?.url) {
    await fxhCapture();
  } else {
    await fxhRun().catch(e => {
      const isAuthFail = e?.code === 401 || e?.msg?.includes("token");
      $.notify("丰享汇签到失败", isAuthFail ? "凭证失效" : "运行异常", isAuthFail ? "打开丰享汇小程序会员页重新抓取凭证" : String(e.message || e));
    }).finally(() => $done());
  }
})();

// 抓取凭证分支
async function fxhCapture() {
  const headers = $request.headers;
  const token = headers["authorization"] || headers["Authorization"];
  if (!token) return $done({});
  const authData = {
    authorization: token,
    ua: headers["User-Agent"] || "",
    referer: headers["Referer"] || "",
    appid: "wxdc0171c19d8ff575",
    updateTime: Date.now()
  };
  $.setdata(JSON.stringify(authData), STORE_KEY);
  $.notify("丰享汇", "✅ 登录凭证已保存", "定时任务将自动签到");
  $done({});
}

// 签到主逻辑
async function fxhRun() {
  const authRaw = $.getdata(STORE_KEY);
  if (!authRaw) {
    $.notify("丰享汇", "❌ 无凭证", "打开丰享汇小程序【会员】页面抓取");
    return;
  }
  const auth = JSON.parse(authRaw);
  const baseHeader = {
    "Authorization": auth.authorization,
    "User-Agent": auth.ua,
    "Referer": auth.referer,
    "Content-Type": "application/json"
  };
  // 1.查询签到状态
  const statusRes = await fxhReq("/fxh-bff/app/wx/scx/sign/getSignInfo", {}, baseHeader);
  if (statusRes?.data?.isSign === 1) {
    $.notify("丰享汇签到", "✅ 今日已签到", "无需重复执行");
    return;
  }
  await sleep(350);
  // 2.发起签到
  const signRes = await fxhReq("/fxh-bff/app/wx/scx/sign/doSign", {}, baseHeader);
  await sleep(350);
  // 3.获取签到结果
  const resultRes = await fxhReq("/fxh-bff/app/wx/scx/sign/getSignInfo", {}, baseHeader);
  if (resultRes?.data?.isSign === 1) {
    $.notify("丰享汇签到", "🎉 签到成功", `签到奖励：${resultRes?.data?.reward || "无"}`);
  } else {
    throw new Error("签到接口返回失败");
  }
}

// 请求封装
async function fxhReq(path, body, headers) {
  const url = `https://fxh.ftms.com.cn${path}`;
  return new Promise((resolve, reject) => {
    $.post({
      url,
      headers,
      body: JSON.stringify(body),
      timeout: 10000
    }, (err, resp, data) => {
      if (err) return reject(err);
      try {
        const res = JSON.parse(data);
        if (res.code !== 200) return reject(res);
        resolve(res);
      } catch (e) {
        reject(e);
      }
    })
  })
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// 简易Env类，QX通用
function Env(name) {
  this.name = name;
  this.notify = function(title, sub, body) {
    $notify(title, sub, body);
  }
  this.getdata = function(k) {
    return $prefs.valueForKey(k);
  }
  this.setdata = function(v, k) {
    return $prefs.setValueForKey(v, k);
  }
}
