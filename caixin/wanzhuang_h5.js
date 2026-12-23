/*
 * 万桩充电 · 扫码落地页去广告（QuantumultX 重写脚本）
 * 命中接口：https://mini-h5.wanzhuangkj.com/mid/ad/v1/u/wz_mini_program/home/WebToMiniProgram
 * 为什么拦：
 *   该接口 data.adUrl 指向 https://xxxx.chenxiworks.cn/index_back.html?s=<pid>（标题「美文推荐」），
 *   这个页面一加载、以及从后台返回（监听 pageshow）都会请求
 *   wr.api.shanhu188.com/api/wr/article/getAdLink?pid=<pid>&limit=<n>
 *   取一篇公众号软文，然后 top.location.replace 整页跳走。
 *   limit 每次 +1（上限 readLimit），所以每次换一篇 —— 现象就是进小程序时跳一次、退出回到落地页又跳一次。
 * 处理：
 *   1. adUrl 置空               不再跳「美文推荐」广告页
 *   2. showNativeSplashAd 置 0  不再走原生开屏
 * 保留：webConfig / wxConfig / aliConfig / companyInfo / qrUrl（支付、跳小程序、二维码回跳都要用）
 * 日志前缀：[WZ-H5]
 */

(function () {
  var raw = $response.body;
  var obj = null;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    console.log("[WZ-H5] 响应不是 JSON，原样放行");
    $done({});
    return;
  }

  var data = obj.data || {};
  var changed = false;
  var parts = [];

  if (data.adUrl) {
    parts.push("adUrl（" + (data.adUrlProvider || "未知渠道") + "：" + data.adUrl + "）");
    data.adUrl = "";
    changed = true;
  }

  if (data.showNativeSplashAd) {
    data.showNativeSplashAd = 0;
    changed = true;
    parts.push("showNativeSplashAd(原生开屏)");
  }

  if (changed) {
    obj.data = data;
    console.log("[WZ-H5] 已清掉：" + parts.join("；"));
    $done({ body: JSON.stringify(obj) });
    return;
  }

  console.log("[WZ-H5] 本次无 adUrl，原样放行");
  $done({});
})();
