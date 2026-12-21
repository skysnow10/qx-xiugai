/*
一汽丰田丰享汇 · 签到 + 查积分
模式1（打开小程序自动抓）：QX rewrite 捕获 Authorization 存入本地
模式2（定时任务）：读本地凭证 → 查积分 → 签到 → 通知
定时：10 8,9 * * *
*/

const KEY = "fxh_auth";
const HOST = "fxh.ftms.com.cn";
const UA = "Mozilla/5.0 (Linux; Android 12; M2012K11AC Build/SKQ1.220303.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/134.0.6998.136 Mobile Safari/537.36 XWEB/1340129 MMWEBSDK/20240301 MMWEBID/9871 MicroMessenger/8.0.48.2580(0x28003036) WeChat/arm64 Weixin NetType/WIFI Language/zh_CN ABI/arm64 MiniProgramEnv/android";

// ================= 模式1：自动抓取凭证 =================
if (typeof $request !== "undefined") {
    const h = $request.headers || {};
    const auth = h["Authorization"] || h["authorization"];
    if (auth) {
        const old = $persistentStore.read(KEY);
        if (old !== auth) {
            $persistentStore.write(auth, KEY);
            $notify("丰享汇", "凭证已更新", "已自动保存 Authorization，可定时签到");
        }
    }
    $done({});
}
// ================= 模式2：定时签到 =================
else {
    !(async () => {
        const auth = $persistentStore.read(KEY);
        if (!auth) {
            $notify("丰享汇", "缺凭证", "先打开一次丰享汇微信小程序，进会员页自动抓取");
            return $done();
        }

        const headers = {
            "Authorization": auth,
            "sessionKey": auth,
            "User-Agent": UA,
            "Content-Type": "application/json"
        };

        // 查积分（含 token 有效性校验）
        let points = "未知";
        try {
            const r = await $task.fetch({
                url: `https://${HOST}/fxh-bff/app/membership/pointsSum`,
                method: "GET",
                headers,
                timeout: 15000
            });
            const j = JSON.parse(r.body);
            if (Number(j.code) !== 200) {
                $notify("丰享汇", "凭证失效", j.message || "请重新打开小程序抓取");
                return $done();
            }
            points = j.data.totalPoints;
        } catch (e) {
            $notify("丰享汇", "查积分异常", e.message);
            return $done();
        }

        // 签到：实测不需要 body 参数
        try {
            const r = await $task.fetch({
                url: `https://${HOST}/fxh-bff/app/membership/signIn`,
                method: "POST",
                headers,
                body: "{}",
                timeout: 15000
            });
            const j = JSON.parse(r.body);
            if (Number(j.code) !== 200) {
                $notify("丰享汇", "签到失败", j.message || j.code);
            } else if (j.data && j.data.reachLimitTimes) {
                $notify("丰享汇", "今日已签到", `当前积分：${points}`);
            } else {
                const add = j.data && (j.data.point || j.data.fawValue);
                $notify("丰享汇", "签到成功", `当前积分：${points}${add ? `，本次+${add}` : ""}`);
            }
        } catch (e) {
            $notify("丰享汇", "签到异常", e.message);
        }
        $done();
    })();
}
